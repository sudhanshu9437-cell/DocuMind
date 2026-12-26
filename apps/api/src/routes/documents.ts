import { normalize } from "@documind/ai";
import { schema, type Db, type Vault } from "@documind/db";
import {
  addDays,
  createDocumentSchema,
  dateIn,
  detectFileType,
  DOCUMENT_ERRORS,
  DOCUMENT_TYPES,
  documentStatusSchema,
  documentTypeSchema,
  idKindIn,
  MIME_EXTENSIONS,
  reminderTitle,
  updateDocumentSchema,
  updateFieldSchema,
  type Document,
  type DocumentErrorCode,
  type DocumentJob,
  type Field,
  type FileMime,
  type Recurrence,
} from "@documind/shared";
import { documentPrefix, pageKey, thumbKey, type Storage } from "@documind/storage";
import { and, asc, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { HttpError, notFound } from "../errors.ts";
import { enforce, type Limits } from "../limits.ts";
import { listReminders, schedule } from "../reminder-queries.ts";
import { currentUser } from "../session.ts";
import { likePattern, decodeCursor, encodeCursor, parseId } from "./helpers.ts";

const { documents, documentPages, extractedFields, folders, reminders, processingJobs } = schema;
const { chatMessages, fileDeletions, auditEvents, idNumbers } = schema;

export interface DocumentDeps {
  db: Db;
  storage: Storage;
  enqueue: (job: DocumentJob) => Promise<void>;
  limits: Limits;
  onError: (error: unknown) => void;
}
type Row = typeof documents.$inferSelect;

/** The only way to address one document: its id AND its owner. */
const owned = (id: string, userId: string) =>
  and(eq(documents.id, id), eq(documents.userId, userId));

export function documentRoutes(deps: DocumentDeps) {
  const { db, storage, limits } = deps;
  const router = Router();

  async function find(id: string, userId: string): Promise<Row> {
    const [row] = await db.select().from(documents).where(owned(id, userId));
    if (!row) throw notFound();
    return row;
  }

  async function checkFolder(folderId: string | null | undefined, userId: string) {
    if (!folderId) return;
    const mine = and(eq(folders.id, folderId), eq(folders.userId, userId));
    if ((await db.$count(folders, mine)) === 0) throw notFound();
  }

  /** If the queue is down the document stays "uploaded" and the worker picks it up later. */
  const enqueue = (row: Pick<Row, "id" | "runId">) =>
    deps.enqueue({ documentId: row.id, runId: row.runId }).catch(deps.onError);

  async function present(where: SQL | undefined, limit: number): Promise<Document[]> {
    const rows = await db
      .select({
        doc: documents,
        stage: processingJobs.stage,
        toReview: sql<number>`(select count(*)::int from ${extractedFields}
          where ${extractedFields.documentId} = ${documents.id}
          and ${extractedFields.status} = 'suggested')`,
      })
      .from(documents)
      .leftJoin(processingJobs, eq(processingJobs.documentId, documents.id))
      .where(where)
      .orderBy(desc(documents.createdAt), desc(documents.id))
      .limit(limit);
    return Promise.all(
      rows.map(async ({ doc, stage, toReview }) => ({
        id: doc.id,
        title: doc.title,
        folderId: doc.folderId,
        docType: documentTypeSchema.nullable().catch(null).parse(doc.docType),
        mimeType: doc.mimeType,
        sizeBytes: doc.sizeBytes,
        pageCount: doc.pageCount,
        status: doc.status,
        stage: doc.status === "processing" ? stage : null,
        error:
          doc.status === "failed"
            ? (DOCUMENT_ERRORS[doc.errorCode as DocumentErrorCode] ??
              DOCUMENT_ERRORS.processing_failed)
            : null,
        summary: doc.summary,
        thumbnailUrl: doc.pageCount
          ? await storage.signDownload(thumbKey(documentPrefix(doc.userId, doc.id)))
          : null,
        toReview,
        starred: doc.starred,
        createdAt: doc.createdAt.toISOString(),
      })),
    );
  }

  const one = async (id: string, userId: string) => {
    const [document] = await present(owned(id, userId), 1);
    if (!document) throw notFound();
    return document;
  };

  router.post("/", async (req, res) => {
    const userId = currentUser(res).id;
    const input = createDocumentSchema.parse(req.body);
    await enforce(limits.read, userId);
    await checkFolder(input.folderId, userId);
    const id = randomUUID();
    const storageKey = `${documentPrefix(userId, id)}original.${MIME_EXTENSIONS[input.mimeType]}`;
    const title =
      input.title ?? (input.filename.replace(/\.[^.]+$/, "").slice(0, 120) || "Document");
    await db.insert(documents).values({
      id,
      userId,
      storageKey,
      title,
      titleEdited: input.title !== undefined,
      docType: input.docType,
      docTypeLocked: input.docType !== undefined,
      folderId: input.folderId,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      status: "pending_upload",
      createdAt: new Date(), // whole milliseconds, so page cursors are exact
    });
    const uploadUrl = await storage.signUpload(storageKey, input.mimeType, input.sizeBytes);
    res.status(201).json({ id, uploadUrl });
  });

  router.post("/:id/complete", async (req, res) => {
    const userId = currentUser(res).id;
    const doc = await find(parseId(req.params.id), userId);
    if (doc.status === "pending_upload") {
      if ((await storage.size(doc.storageKey)) !== doc.sizeBytes) {
        throw new HttpError(409, "upload_missing", "The upload did not finish. Please try again.");
      }
      const type = detectFileType(await storage.get(doc.storageKey, 32));
      if (type !== doc.mimeType) {
        await remove(doc);
        throw new HttpError(
          400,
          "wrong_file_type",
          type === "heic"
            ? "iPhone HEIC photos are not supported yet. Save the photo as JPG and add it again."
            : "This file is not a real PDF, JPG or PNG. Please choose another file.",
        );
      }
      const [updated] = await db
        .update(documents)
        .set({ status: "uploaded", updatedAt: new Date() })
        .where(and(owned(doc.id, userId), eq(documents.status, "pending_upload")))
        .returning();
      if (updated) await enqueue(updated);
    }
    res.json(await one(doc.id, userId));
  });

  const listQuery = z.object({
    folder: z.union([z.uuid(), z.literal("none")]).optional(),
    type: documentTypeSchema.optional(),
    status: documentStatusSchema.optional(),
    starred: z.literal("true").optional(),
    q: z.string().trim().max(100).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(30),
    cursor: z.string().optional(),
  });
  router.get("/", async (req, res) => {
    const userId = currentUser(res).id;
    const query = listQuery.parse(req.query);
    const after = query.cursor ? decodeCursor(query.cursor) : null;
    const rows = await present(
      and(
        eq(documents.userId, userId),
        // Uploads that never finished are not documents yet.
        sql`${documents.status} <> 'pending_upload'`,
        query.folder === "none" ? sql`${documents.folderId} is null` : undefined,
        query.folder && query.folder !== "none" ? eq(documents.folderId, query.folder) : undefined,
        query.type && eq(documents.docType, query.type),
        query.status && eq(documents.status, query.status),
        query.starred && eq(documents.starred, true),
        query.q ? matches(query.q) : undefined,
        after
          ? sql`(${documents.createdAt}, ${documents.id}) < (${after.createdAt.toISOString()}::timestamptz, ${after.id}::uuid)`
          : undefined,
      ),
      query.limit + 1,
    );
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    res.json({
      documents: page,
      nextCursor:
        rows.length > query.limit && last
          ? encodeCursor({ id: last.id, createdAt: new Date(last.createdAt) })
          : null,
    });
  });

  router.get("/:id", async (req, res) => {
    const userId = currentUser(res).id;
    const id = parseId(req.params.id);
    const [document, fields, reminderList] = await Promise.all([
      one(id, userId),
      db
        .select()
        .from(extractedFields)
        .where(and(eq(extractedFields.documentId, id), eq(extractedFields.userId, userId)))
        .orderBy(asc(extractedFields.position), asc(extractedFields.key)),
      listReminders(db, and(eq(reminders.documentId, id), eq(reminders.userId, userId))),
    ]);
    res.json({ ...document, fields: fields.map(toField), reminders: reminderList });
  });

  router.patch("/:id", async (req, res) => {
    const userId = currentUser(res).id;
    const doc = await find(parseId(req.params.id), userId);
    const { title, folderId, docType, starred } = updateDocumentSchema.parse(req.body);
    await checkFolder(folderId, userId);
    const newType = docType !== undefined && docType !== doc.docType;
    if (newType) {
      if (doc.status !== "ready" && doc.status !== "failed") throw busy();
      await enforce(limits.read, userId);
    }
    const [updated] = await db
      .update(documents)
      .set({
        updatedAt: new Date(),
        ...(title !== undefined && { title, titleEdited: true }),
        ...(folderId !== undefined && { folderId }),
        ...(starred !== undefined && { starred }),
        ...(newType && { docType, docTypeLocked: true, status: "uploaded", runId: randomUUID() }),
      })
      .where(owned(doc.id, userId))
      .returning();
    if (!updated) throw notFound();
    if (newType) await enqueue(updated);
    res.json(await one(doc.id, userId));
  });

  /** Reads the document again, after a failure or when the user asks for it. */
  router.post("/:id/retry", async (req, res) => {
    const userId = currentUser(res).id;
    const doc = await find(parseId(req.params.id), userId);
    if (doc.status !== "ready" && doc.status !== "failed") throw busy();
    await enforce(limits.read, userId);
    const [updated] = await db
      .update(documents)
      .set({ status: "uploaded", errorCode: null, runId: randomUUID(), updatedAt: new Date() })
      .where(and(owned(doc.id, userId), eq(documents.runId, doc.runId)))
      .returning();
    if (updated) await enqueue(updated);
    res.json(await one(doc.id, userId));
  });

  async function remove(doc: Row) {
    await db.transaction(async (tx) => {
      await tx.delete(documents).where(owned(doc.id, doc.userId));
      await tx.insert(fileDeletions).values({ prefix: documentPrefix(doc.userId, doc.id) });
      // Answers based on this document repeat its content, so they go too.
      await tx
        .update(chatMessages)
        .set({
          content: "This answer was removed because its document was deleted.",
          status: "removed",
          citations: [],
        })
        .where(
          and(
            eq(chatMessages.userId, doc.userId),
            sql`${chatMessages.citations} @> ${JSON.stringify([{ documentId: doc.id }])}::jsonb`,
          ),
        );
    });
    // Usually the files are gone at once. If not, the worker finishes the job.
    await storage.deletePrefix(documentPrefix(doc.userId, doc.id)).catch(deps.onError);
  }

  router.delete("/:id", async (req, res) => {
    const userId = currentUser(res).id;
    const doc = await find(parseId(req.params.id), userId);
    await remove(doc);
    await db.insert(auditEvents).values({ userId, event: "document_deleted" });
    res.status(204).end();
  });

  router.get("/:id/file", async (req, res) => {
    const doc = await find(parseId(req.params.id), currentUser(res).id);
    if (doc.status === "pending_upload") throw notFound();
    const filename = `${doc.title}.${MIME_EXTENSIONS[doc.mimeType as FileMime]}`;
    res.json({ url: await storage.signDownload(doc.storageKey, filename) });
  });

  router.get("/:id/pages/:page", async (req, res) => {
    const userId = currentUser(res).id;
    const id = parseId(req.params.id);
    const page = await readPage(db, { id, userId }, req.params.page);
    const key = pageKey(documentPrefix(userId, id), page.pageNumber);
    res.json({ ...page, imageUrl: await storage.signDownload(key) });
  });

  return router;
}

/** Every word must be in the name, summary, type, folder or facts. Always combined with the owner. */
function matches(search: string): SQL | undefined {
  return and(
    ...search
      .split(/\s+/)
      .slice(0, 8)
      .map((word) => {
        const pattern = likePattern(word);
        const types = Object.entries(DOCUMENT_TYPES)
          .filter(([, { label }]) => label.toLowerCase().includes(word.toLowerCase()))
          .map(([key]) => key);
        return or(
          ilike(documents.title, pattern),
          ilike(documents.summary, pattern),
          types.length > 0 ? inArray(documents.docType, types) : undefined,
          sql`exists (select 1 from ${folders} where ${folders.id} = ${documents.folderId}
            and ${folders.name} ilike ${pattern})`,
          sql`exists (select 1 from ${extractedFields}
            where ${extractedFields.documentId} = ${documents.id}
            and ${extractedFields.status} <> 'rejected'
            and ${extractedFields.normalizedValue} ilike ${pattern})`,
        );
      }),
  );
}

/** One page of a document of this owner. The caller decides who may see it. */
export async function readPage(db: Db, doc: Pick<Row, "id" | "userId">, number: unknown) {
  const pageNumber = z.coerce.number().int().min(1).max(1000).safeParse(number);
  if (!pageNumber.success) throw notFound();
  const [page] = await db
    .select({
      pageNumber: documentPages.pageNumber,
      text: documentPages.text,
      ocrUsed: documentPages.ocrUsed,
    })
    .from(documentPages)
    .where(
      and(
        eq(documentPages.documentId, doc.id),
        eq(documentPages.userId, doc.userId),
        eq(documentPages.pageNumber, pageNumber.data),
      ),
    );
  if (!page) throw notFound();
  return page;
}

const busy = () =>
  new HttpError(409, "document_busy", "This document is still being read. Please wait a moment.");

export const toField = (row: typeof extractedFields.$inferSelect): Field => ({
  id: row.id,
  key: row.key,
  label: row.label,
  value: row.normalizedValue,
  valueType: row.valueType,
  pageNumber: row.pageNumber,
  snippet: row.snippet,
  boxes: row.boxes,
  confidence: row.confidence,
  status: row.status,
  editedByUser: row.editedByUser,
});

const FREQUENCIES: [RegExp, Recurrence][] = [
  [/half|semi|6 months/i, "half_yearly"],
  [/quarter/i, "quarterly"],
  [/month/i, "monthly"],
  [/year|annual/i, "yearly"],
];

export function fieldRoutes({ db, vault }: { db: Db; vault: Vault }) {
  const router = Router();

  router.patch("/:id", async (req, res) => {
    const user = currentUser(res);
    const id = parseId(req.params.id);
    const input = updateFieldSchema.parse(req.body);
    const mine = and(eq(extractedFields.id, id), eq(extractedFields.userId, user.id));

    const field = await db.transaction(async (tx) => {
      const [row] = await tx.select().from(extractedFields).where(mine).for("update");
      if (!row) throw notFound();
      if (input.action === "reject") {
        await tx.delete(reminders).where(eq(reminders.fieldId, id));
        if (row.valueType === "id_masked") {
          await tx
            .delete(idNumbers)
            .where(and(eq(idNumbers.documentId, row.documentId), eq(idNumbers.key, row.key)));
        }
        const [rejected] = await tx
          .update(extractedFields)
          .set({ status: "rejected", confirmedAt: null })
          .where(mine)
          .returning();
        return rejected!;
      }

      const typed = input.value !== undefined && input.value !== row.normalizedValue;
      const value = typed ? normalize(row.valueType, input.value!) : row.normalizedValue;
      if (!value) {
        const hint = { date: "Enter a valid date.", amount: "Enter an amount, such as 1486.50." };
        throw new HttpError(
          400,
          "invalid_input",
          hint[row.valueType as "date" | "amount"] ?? "Enter a valid value.",
        );
      }
      const [confirmed] = await tx
        .update(extractedFields)
        .set({
          normalizedValue: value,
          status: "confirmed",
          confirmedAt: new Date(),
          editedByUser: row.editedByUser || typed,
        })
        .where(mine)
        .returning();

      // The fact shows the last 4 characters. The number as typed is kept encrypted.
      if (typed && row.valueType === "id_masked" && !input.value!.includes("•")) {
        const sealed = vault.seal(input.value!, row);
        await tx
          .insert(idNumbers)
          .values({
            documentId: row.documentId,
            userId: user.id,
            key: row.key,
            kind: idKindIn(row.label) ?? "other",
            sealed,
            pageNumber: row.pageNumber,
          })
          .onConflictDoUpdate({ target: [idNumbers.documentId, idNumbers.key], set: { sealed } });
      }

      const [doc] = await tx
        .select({ docType: documents.docType })
        .from(documents)
        .where(eq(documents.id, row.documentId));
      const title = reminderTitle(doc!.docType, row.key, row.label);
      if (row.valueType === "date" && title) await suggestReminder(row, value, title);
      return confirmed!;

      async function suggestReminder(source: typeof row & object, dueOn: string, reminder: string) {
        const [existing] = await tx.select().from(reminders).where(eq(reminders.fieldId, id));
        if (existing) {
          if (existing.dueOn === dueOn) return;
          const active = existing.status !== "suggested" && existing.status !== "done";
          await tx
            .update(reminders)
            .set(active ? schedule(dueOn, user.timezone) : { dueOn, status: "suggested" })
            .where(eq(reminders.id, existing.id));
          return;
        }
        // Nobody needs a reminder for something that passed long ago.
        if (dueOn < addDays(dateIn(user.timezone), -30)) return;
        const [frequency] = await tx
          .select({ value: extractedFields.normalizedValue })
          .from(extractedFields)
          .where(
            and(
              eq(extractedFields.documentId, source.documentId),
              eq(extractedFields.key, "premium_frequency"),
            ),
          );
        const recurrence =
          (row!.key === "next_premium_due_date" &&
            FREQUENCIES.find(([pattern]) => pattern.test(frequency?.value ?? ""))?.[1]) ||
          "none";
        await tx.insert(reminders).values({
          userId: user.id,
          documentId: source.documentId,
          fieldId: id,
          title: reminder,
          dueOn,
          recurrence,
          status: "suggested",
          idempotencyKey: `field:${id}`,
        });
      }
    });

    res.json({
      field: toField(field),
      reminders: await listReminders(
        db,
        and(eq(reminders.documentId, field.documentId), eq(reminders.userId, user.id)),
      ),
    });
  });

  return router;
}
