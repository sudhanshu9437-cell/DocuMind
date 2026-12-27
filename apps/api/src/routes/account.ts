import { schema, type Db, type Vault } from "@documind/db";
import { MIME_EXTENSIONS, type FileMime } from "@documind/shared";
import { userPrefix, type Storage } from "@documind/storage";
import { ZipArchive } from "archiver";
import { asc, eq, like, or, sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { HttpError } from "../errors.ts";
import { currentUser } from "../session.ts";

const { users, folders, documents, documentPages, extractedFields, reminders } = schema;
const { documentExplanations, documentShares, friendships } = schema;
const { chatThreads, chatMessages, auditEvents, fileDeletions, verifications, idNumbers } = schema;

export function accountRoutes(deps: {
  db: Db;
  storage: Storage;
  vault: Vault;
  onError: (error: unknown) => void;
}) {
  const { db, storage, vault, onError } = deps;
  const router = Router();

  /** Everything we hold about the user as one ZIP: data as JSON, plus the original files. */
  router.get("/export", async (_req, res) => {
    const { id } = currentUser(res);
    const data = {
      profile: await db.select().from(users).where(eq(users.id, id)),
      folders: await db.select().from(folders).where(eq(folders.userId, id)),
      documents: await db.select().from(documents).where(eq(documents.userId, id)),
      pages: await db.select().from(documentPages).where(eq(documentPages.userId, id)),
      facts: await db.select().from(extractedFields).where(eq(extractedFields.userId, id)),
      idNumbers: (await db.select().from(idNumbers).where(eq(idNumbers.userId, id))).map(
        ({ sealed, ...row }) => ({ ...row, number: vault.open(sealed, row) }),
      ),
      explanations: await db
        .select()
        .from(documentExplanations)
        .where(eq(documentExplanations.userId, id)),
      shares: await db.select().from(documentShares).where(eq(documentShares.userId, id)),
      friends: await db
        .select({
          name: users.name,
          username: users.username,
          addedAt: friendships.createdAt,
        })
        .from(friendships)
        .innerJoin(users, eq(users.id, friendships.friendId))
        .where(eq(friendships.userId, id)),
      reminders: await db.select().from(reminders).where(eq(reminders.userId, id)),
      chats: await db.select().from(chatThreads).where(eq(chatThreads.userId, id)),
      messages: await db
        .select()
        .from(chatMessages)
        .where(eq(chatMessages.userId, id))
        .orderBy(asc(chatMessages.createdAt)),
      activity: await db.select().from(auditEvents).where(eq(auditEvents.userId, id)),
    };
    const files = await db
      .select({
        id: documents.id,
        title: documents.title,
        key: documents.storageKey,
        mime: documents.mimeType,
      })
      .from(documents)
      .where(sql`${documents.userId} = ${id} and ${documents.status} <> 'pending_upload'`);
    await db.insert(auditEvents).values({ userId: id, event: "exported" });

    const zip = new ZipArchive({ zlib: { level: 6 } });
    // The download has already started, so an error can only cut it off.
    const abort = (error: unknown) => {
      onError(error);
      res.destroy();
    };
    zip.on("error", abort);
    res.attachment("my-documents.zip");
    zip.pipe(res);
    zip.append(JSON.stringify(data, null, 2), { name: "data.json" });
    try {
      for (const file of files) {
        if (res.destroyed) return;
        const name = file.title.replace(/[^\p{L}\p{M}\p{N} ._-]/gu, "_").slice(0, 80);
        const extension = MIME_EXTENSIONS[file.mime as FileMime];
        // One file at a time, so a large account does not fill the memory.
        const bytes = Buffer.from(await storage.get(file.key));
        await new Promise<void>((resolve) => {
          zip.once("entry", () => resolve());
          res.once("close", () => resolve());
          zip.append(bytes, { name: `files/${name} (${file.id.slice(0, 8)}).${extension}` });
        });
      }
      await zip.finalize();
    } catch (error) {
      abort(error);
    }
  });

  const deleteSchema = z.strictObject({ email: z.string() });
  router.delete("/", async (req, res) => {
    const user = currentUser(res);
    const { email } = deleteSchema.parse(req.body);
    if (email.trim().toLowerCase() !== user.email.toLowerCase()) {
      throw new HttpError(400, "email_mismatch", "Type your own email address to confirm.");
    }
    await db.transaction(async (tx) => {
      // All other tables follow the user through foreign keys.
      await tx.delete(users).where(eq(users.id, user.id));
      await tx.insert(fileDeletions).values({ prefix: userPrefix(user.id) });
      // What others shared with this address. A new account with it starts empty.
      await tx
        .delete(documentShares)
        .where(eq(documentShares.recipientEmail, user.email.toLowerCase()));
      const escaped = user.email.replace(/[\\%_]/g, "\\$&");
      await tx
        .delete(verifications)
        .where(
          or(
            eq(verifications.identifier, user.email),
            like(verifications.identifier, `%-${escaped}`),
          ),
        );
    });
    await storage.deletePrefix(userPrefix(user.id)).catch(onError);
    res.status(204).end();
  });

  return router;
}
