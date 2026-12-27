import { schema } from "@documind/db";
import {
  documentTypeSchema,
  MIME_EXTENSIONS,
  shareDocumentSchema,
  type FileMime,
  type Me,
  type SentShare,
  type Share,
  type SharedDocument,
  type SharedDocumentDetail,
} from "@documind/shared";
import { documentPrefix, pageKey, thumbKey } from "@documind/storage";
import { and, asc, desc, eq, isNull, ne, or, type SQL } from "drizzle-orm";
import { Router, type Response } from "express";
import { randomUUID } from "node:crypto";
import { HttpError, notFound } from "../errors.ts";
import { enforce } from "../limits.ts";
import { currentUser } from "../session.ts";
import { readPage, toField, type DocumentDeps } from "./documents.ts";
import { parseId } from "./helpers.ts";

const { documents, documentShares, extractedFields, users, auditEvents } = schema;

const toShare = (row: typeof documentShares.$inferSelect, username: string | null): Share => ({
  id: row.id,
  to: { username, email: row.recipientEmail },
  createdAt: row.createdAt.toISOString(),
});

/** Everything others shared with this person. */
export const receivedBy = (user: Pick<Me, "id" | "email">) =>
  or(
    eq(documentShares.recipientId, user.id),
    eq(documentShares.recipientEmail, user.email.toLowerCase()),
  );

/** For the owner: who can see a document. Mounted under /documents. */
export function documentShareRoutes({ db, limits }: DocumentDeps) {
  const router = Router();

  async function findOwned(id: unknown, userId: string) {
    const [doc] = await db
      .select()
      .from(documents)
      .where(and(eq(documents.id, parseId(id)), eq(documents.userId, userId)));
    if (!doc) throw notFound();
    return doc;
  }

  router.get("/:id/shares", async (req, res) => {
    const doc = await findOwned(req.params.id, currentUser(res).id);
    const rows = await db
      .select({ share: documentShares, username: users.username })
      .from(documentShares)
      .leftJoin(users, eq(users.id, documentShares.recipientId))
      .where(eq(documentShares.documentId, doc.id))
      .orderBy(asc(documentShares.createdAt));
    res.json({ shares: rows.map((r) => toShare(r.share, r.username)) });
  });

  /**
   * A username must exist. For an email address the answer is the same whether or not it has an
   * account, so nobody can use this to find out who uses the app. Login proves the address, so only
   * its owner can open the document.
   */
  router.post("/:id/shares", async (req, res) => {
    const user = currentUser(res);
    const { to } = shareDocumentSchema.parse(req.body);
    const doc = await findOwned(req.params.id, user.id);
    if ("email" in to ? to.email === user.email.toLowerCase() : to.username === user.username) {
      throw new HttpError(400, "own_account", "This is you. Enter someone else.");
    }
    if (doc.status !== "ready") {
      throw new HttpError(409, "document_busy", "Wait until this document has been read.");
    }
    await enforce(limits.share, user.id);
    let recipient: { recipientEmail: string } | { recipientId: string };
    if ("email" in to) recipient = { recipientEmail: to.email };
    else {
      const [found] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.username, to.username));
      if (!found) {
        throw new HttpError(
          404,
          "unknown_username",
          "Nobody has this username. Check the spelling.",
        );
      }
      recipient = { recipientId: found.id };
    }
    const [created] = await db
      .insert(documentShares)
      .values({ documentId: doc.id, userId: user.id, ...recipient })
      .onConflictDoNothing()
      .returning();
    if (!created) {
      throw new HttpError(409, "already_shared", "You already share this with them.");
    }
    await db.insert(auditEvents).values({ userId: user.id, event: "document_shared" });
    res.status(201).json(toShare(created, "username" in to ? to.username : null));
  });

  router.delete("/:id/shares/:shareId", async (req, res) => {
    const removed = await db
      .delete(documentShares)
      .where(
        and(
          eq(documentShares.id, parseId(req.params.shareId)),
          eq(documentShares.documentId, parseId(req.params.id)),
          eq(documentShares.userId, currentUser(res).id),
        ),
      )
      .returning({ id: documentShares.id });
    if (removed.length === 0) throw notFound();
    res.status(204).end();
  });

  return router;
}

/** For the other person: read-only access through the id of the share, never of the document. */
export function sharedRoutes(deps: DocumentDeps) {
  const { db, storage, limits } = deps;
  const router = Router();

  /** Every query below goes through this, so a share only ever works for its own person. */
  const mine = (res: Response, id?: unknown) =>
    and(
      receivedBy(currentUser(res)),
      id === undefined ? undefined : eq(documentShares.id, parseId(id)),
    );

  const select = (where: SQL | undefined) =>
    db
      .select({
        share: documentShares,
        doc: documents,
        owner: { name: users.name, username: users.username },
      })
      .from(documentShares)
      .innerJoin(documents, eq(documents.id, documentShares.documentId))
      .innerJoin(users, eq(users.id, documentShares.userId))
      .where(where)
      .orderBy(desc(documentShares.createdAt))
      .limit(200);
  type Row = Awaited<ReturnType<typeof select>>[number];

  async function find(res: Response, id: unknown): Promise<Row> {
    const [row] = await select(mine(res, id));
    if (!row) throw notFound();
    return row;
  }

  const thumbnail = async (doc: Row["doc"]) =>
    doc.pageCount ? storage.signDownload(thumbKey(documentPrefix(doc.userId, doc.id))) : null;

  const present = async ({ share, doc, owner }: Row): Promise<SharedDocument> => ({
    id: share.id,
    title: doc.title,
    docType: documentTypeSchema.nullable().catch(null).parse(doc.docType),
    pageCount: doc.pageCount,
    thumbnailUrl: await thumbnail(doc),
    sharedBy: owner,
    savedDocumentId: share.savedDocumentId,
    seen: share.seenAt !== null,
    sharedAt: share.createdAt.toISOString(),
  });

  router.get("/", async (_req, res) => {
    const rows = await select(mine(res));
    res.json({ documents: await Promise.all(rows.map(present)) });
  });

  /** The other direction: what the user shared, one entry per person. */
  router.get("/sent", async (_req, res) => {
    const rows = await db
      .select({ share: documentShares, doc: documents, username: users.username })
      .from(documentShares)
      .innerJoin(documents, eq(documents.id, documentShares.documentId))
      .leftJoin(users, eq(users.id, documentShares.recipientId))
      .where(eq(documentShares.userId, currentUser(res).id))
      .orderBy(desc(documentShares.createdAt))
      .limit(200);
    const shares: SentShare[] = await Promise.all(
      rows.map(async ({ share, doc, username }) => ({
        ...toShare(share, username),
        documentId: doc.id,
        title: doc.title,
        thumbnailUrl: await thumbnail(doc),
      })),
    );
    res.json({ shares });
  });

  router.get("/:id", async (req, res) => {
    const row = await find(res, req.params.id);
    if (!row.share.seenAt) {
      await db
        .update(documentShares)
        .set({ seenAt: new Date() })
        .where(and(eq(documentShares.id, row.share.id), isNull(documentShares.seenAt)));
    }
    const fields = await db
      .select()
      .from(extractedFields)
      .where(
        and(eq(extractedFields.documentId, row.doc.id), ne(extractedFields.status, "rejected")),
      )
      .orderBy(asc(extractedFields.position), asc(extractedFields.key));
    const body: SharedDocumentDetail = {
      ...(await present(row)),
      summary: row.doc.summary,
      fields: fields.map(toField),
    };
    res.json(body);
  });

  router.get("/:id/pages/:page", async (req, res) => {
    const { doc } = await find(res, req.params.id);
    const page = await readPage(db, doc, req.params.page);
    const key = pageKey(documentPrefix(doc.userId, doc.id), page.pageNumber);
    res.json({ ...page, imageUrl: await storage.signDownload(key) });
  });

  router.get("/:id/file", async (req, res) => {
    const { doc } = await find(res, req.params.id);
    const filename = `${doc.title}.${MIME_EXTENSIONS[doc.mimeType as FileMime]}`;
    const mode = req.query.download === "1" ? "attachment" : "inline";
    res.json({ url: await storage.signDownload(doc.storageKey, filename, mode) });
  });

  /**
   * Puts a copy in the user's own documents. It is a separate document from then on: it is read
   * again for its new owner and stays when the original is deleted or no longer shared.
   */
  router.post("/:id/save", async (req, res) => {
    const userId = currentUser(res).id;
    const { share, doc } = await find(res, req.params.id);
    if (share.savedDocumentId) {
      res.json({ documentId: share.savedDocumentId });
      return;
    }
    await enforce(limits.read, userId);
    const id = randomUUID();
    const prefix = documentPrefix(userId, id);
    const storageKey = `${prefix}original.${MIME_EXTENSIONS[doc.mimeType as FileMime]}`;
    try {
      await storage.copy(doc.storageKey, storageKey);
      const result = await db.transaction(async (tx) => {
        // The lock makes a double click save only one copy, and stops if access just ended.
        const [current] = await tx
          .select()
          .from(documentShares)
          .where(mine(res, share.id))
          .for("update");
        if (!current) throw notFound();
        if (current.savedDocumentId) return { documentId: current.savedDocumentId, created: null };
        const [created] = await tx
          .insert(documents)
          .values({
            id,
            userId,
            storageKey,
            title: doc.title,
            titleEdited: true,
            docType: doc.docType,
            docTypeLocked: doc.docType !== null,
            mimeType: doc.mimeType,
            sizeBytes: doc.sizeBytes,
            status: "uploaded",
            createdAt: new Date(), // whole milliseconds, so page cursors are exact
          })
          .returning();
        await tx
          .update(documentShares)
          .set({ savedDocumentId: id })
          .where(eq(documentShares.id, share.id));
        return { documentId: id, created: created! };
      });
      if (result.created) {
        // If the queue is down, the worker picks the document up later.
        await deps.enqueue({ documentId: id, runId: result.created.runId }).catch(deps.onError);
      } else {
        await storage.deletePrefix(prefix).catch(deps.onError);
      }
      res.status(result.created ? 201 : 200).json({ documentId: result.documentId });
    } catch (error) {
      await storage.deletePrefix(prefix).catch(deps.onError);
      throw error;
    }
  });

  /** Removes it from the user's own list. The original and saved copies stay. */
  router.delete("/:id", async (req, res) => {
    const removed = await db
      .delete(documentShares)
      .where(mine(res, req.params.id))
      .returning({ id: documentShares.id });
    if (removed.length === 0) throw notFound();
    res.status(204).end();
  });

  return router;
}
