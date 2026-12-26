import type { AiProvider } from "@documind/ai";
import { AiUnavailableError, DocumentError } from "@documind/ai";
import { chunkPages, readFile, understand } from "@documind/ai/pipeline";
import { schema, type Db, type Vault } from "@documind/db";
import {
  detectFileType,
  documentTypeSchema,
  type DocumentErrorCode,
  type DocumentJob,
} from "@documind/shared";
import { documentPrefix, pageKey, thumbKey, type Storage } from "@documind/storage";
import { and, eq, notInArray, sql } from "drizzle-orm";

const { documents, documentPages, extractedFields, chunks, processingJobs, fileDeletions } = schema;
const { idNumbers } = schema;

export interface ProcessDeps {
  db: Db;
  storage: Storage;
  ai: AiProvider;
  vault: Vault;
}

/**
 * Reads one document from start to finish. Safe to run twice: results replace each other,
 * and a job with an old runId stops without changing anything.
 */
export async function processDocument(
  deps: ProcessDeps,
  job: DocumentJob,
  attempt: { number: number; isLast: boolean },
): Promise<"done" | "skipped" | "failed"> {
  const { db, storage, ai } = deps;
  const current = and(eq(documents.id, job.documentId), eq(documents.runId, job.runId));

  const [doc] = await db
    .update(documents)
    .set({ status: "processing", errorCode: null, updatedAt: new Date() })
    .where(and(current, sql`${documents.status} in ('uploaded', 'processing')`))
    .returning();
  if (!doc) return "skipped";

  const owner = { documentId: doc.id, userId: doc.userId };
  const stage = async (name: string) => {
    const values = { ...owner, stage: name, attempts: attempt.number, updatedAt: new Date() };
    await db
      .insert(processingJobs)
      .values(values)
      .onConflictDoUpdate({ target: processingJobs.documentId, set: values });
  };

  try {
    await stage("reading");
    const bytes = await storage.get(doc.storageKey);
    const type = detectFileType(bytes);
    if (!type || type === "heic") throw new DocumentError("unreadable_file");
    const { pages, thumbnail } = await readFile(bytes, type, ai);

    const prefix = documentPrefix(doc.userId, doc.id);
    await storage.put(thumbKey(prefix), thumbnail, "image/webp");
    for (const page of pages) {
      await storage.put(pageKey(prefix, page.number), page.image, "image/webp");
    }

    await stage("understanding");
    const chosen = doc.docTypeLocked ? documentTypeSchema.parse(doc.docType) : undefined;
    const result = await understand(pages, ai, chosen);

    await stage("indexing");
    const pieces = chunkPages(result.pages);
    const vectors = pieces.length
      ? await ai.embed(
          pieces.map((p) => p.content),
          "document",
        )
      : [];

    const saved = await db.transaction(async (tx) => {
      // Locks the row, so a delete or a newer request cannot slip in between.
      const [still] = await tx
        .select({ titleEdited: documents.titleEdited })
        .from(documents)
        .where(current)
        .for("update");
      if (!still) return false;

      await tx.delete(documentPages).where(eq(documentPages.documentId, doc.id));
      await tx
        .insert(documentPages)
        .values(result.pages.map((p) => ({ ...owner, pageNumber: p.number, ...p })));

      await tx.delete(chunks).where(eq(chunks.documentId, doc.id));
      if (pieces.length > 0) {
        await tx.insert(chunks).values(
          pieces.map((p, i) => ({
            ...owner,
            ...p,
            chunkIndex: i,
            embedding: vectors[i]!,
            embeddingModel: ai.embeddingModel,
          })),
        );
      }

      // Facts the user has confirmed or rejected stay exactly as they are.
      await tx
        .delete(extractedFields)
        .where(
          and(eq(extractedFields.documentId, doc.id), eq(extractedFields.status, "suggested")),
        );
      const kept = await tx
        .select({
          key: extractedFields.key,
          status: extractedFields.status,
          edited: extractedFields.editedByUser,
        })
        .from(extractedFields)
        .where(eq(extractedFields.documentId, doc.id));
      const keptKeys = new Set(kept.map((k) => k.key));
      const fresh = result.facts.filter((f) => !keptKeys.has(f.key));
      if (fresh.length > 0) {
        await tx
          .insert(extractedFields)
          .values(
            fresh.map((fact) => ({ ...owner, ...fact, position: result.facts.indexOf(fact) })),
          );
      }

      // A number the user typed stays, and one they rejected does not come back.
      const settled = kept.filter((k) => k.edited || k.status === "rejected").map((k) => k.key);
      await tx
        .delete(idNumbers)
        .where(
          and(
            eq(idNumbers.documentId, doc.id),
            settled.length > 0 ? notInArray(idNumbers.key, settled) : undefined,
          ),
        );
      const numbers = result.numbers.filter((n) => !settled.includes(n.key));
      if (numbers.length > 0) {
        await tx.insert(idNumbers).values(
          numbers.map(({ value, ...number }) => ({
            ...owner,
            ...number,
            sealed: deps.vault.seal(value, owner),
          })),
        );
      }

      await tx
        .update(documents)
        .set({
          status: "ready",
          docType: result.docType,
          docTypeConfidence: result.docTypeConfidence,
          summary: result.summary,
          pageCount: pages.length,
          updatedAt: new Date(),
          ...(!still.titleEdited && { title: result.title }),
        })
        .where(current);
      await tx.delete(processingJobs).where(eq(processingJobs.documentId, doc.id));
      return true;
    });
    if (!saved) await forgetFilesIfDeleted(db, doc);
    return saved ? "done" : "skipped";
  } catch (error) {
    // Deleting a document while it is read also ends up here.
    if ((await db.$count(documents, current)) === 0) {
      await forgetFilesIfDeleted(db, doc);
      return "skipped";
    }
    if (!(error instanceof DocumentError) && !attempt.isLast) {
      await stage("waiting to retry").catch(() => {});
      throw error;
    }
    const code: DocumentErrorCode =
      error instanceof DocumentError
        ? error.code
        : error instanceof AiUnavailableError
          ? "ai_unavailable"
          : "processing_failed";
    await db
      .update(documents)
      .set({ status: "failed", errorCode: code, updatedAt: new Date() })
      .where(current);
    await db
      .update(processingJobs)
      .set({ lastErrorCode: code, updatedAt: new Date() })
      .where(eq(processingJobs.documentId, doc.id));
    // Unexpected errors go to the log. Expected ones are already explained to the user.
    if (code === "processing_failed") throw error;
    return "failed";
  }
}

/** If the document was deleted while we worked, the files we just wrote must go too. */
async function forgetFilesIfDeleted(db: Db, doc: { id: string; userId: string }) {
  if ((await db.$count(documents, eq(documents.id, doc.id))) > 0) return;
  await db.insert(fileDeletions).values({ prefix: documentPrefix(doc.userId, doc.id) });
}

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);

/** Repairs what a crash can leave behind. Runs every minute. */
export async function cleanUp(
  deps: Pick<ProcessDeps, "db" | "storage"> & { enqueue: (job: DocumentJob) => Promise<void> },
) {
  const { db, storage, enqueue } = deps;

  // Files of deleted documents. Each prefix is swept for 10 minutes, because an upload link
  // that was handed out earlier can still be used for a few minutes.
  const swept: string[] = [];
  for (const row of await db.select().from(fileDeletions).limit(100)) {
    await storage.deletePrefix(row.prefix);
    if (row.createdAt < minutesAgo(10)) swept.push(row.id);
  }
  if (swept.length > 0) {
    await db.delete(fileDeletions).where(
      sql`${fileDeletions.id} in (${sql.join(
        swept.map((id) => sql`${id}::uuid`),
        sql`, `,
      )})`,
    );
  }

  // Uploads that were never finished.
  await db.transaction(async (tx) => {
    const abandoned = await tx
      .delete(documents)
      .where(
        and(
          eq(documents.status, "pending_upload"),
          sql`${documents.createdAt} < ${minutesAgo(24 * 60).toISOString()}`,
        ),
      )
      .returning({ id: documents.id, userId: documents.userId });
    if (abandoned.length > 0) {
      await tx
        .insert(fileDeletions)
        .values(abandoned.map((d) => ({ prefix: documentPrefix(d.userId, d.id) })));
    }
  });

  // Jobs that were lost, for example because Redis restarted. The runId is also the job id,
  // so a job that is still in the queue is not added twice.
  const stuck = await db
    .select({ documentId: documents.id, runId: documents.runId })
    .from(documents)
    .where(
      sql`(${documents.status} = 'uploaded' and ${documents.updatedAt} < ${minutesAgo(2).toISOString()})
        or (${documents.status} = 'processing' and ${documents.updatedAt} < ${minutesAgo(30).toISOString()})`,
    )
    .limit(100);
  for (const job of stuck) await enqueue(job);
}
