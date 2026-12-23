import { schema, type Db } from "@documind/db";
import { createFolderSchema, MAX_FOLDERS, updateFolderSchema, type Folder } from "@documind/shared";
import { and, asc, eq } from "drizzle-orm";
import { Router } from "express";
import { HttpError, notFound } from "../errors.ts";
import { currentUser } from "../session.ts";
import { isDuplicate, parseId } from "./helpers.ts";

const { folders, documents } = schema;

/** The only way to address one folder: its id AND its owner. */
const owned = (id: string, userId: string) => and(eq(folders.id, id), eq(folders.userId, userId));

const toFolder = (row: typeof folders.$inferSelect): Folder => ({
  id: row.id,
  name: row.name,
  kind: row.kind,
  createdAt: row.createdAt.toISOString(),
});

/** Turns the database's "name already used" error into a friendly one. */
async function withUniqueName<T>(query: Promise<T>): Promise<T> {
  try {
    return await query;
  } catch (error) {
    if (isDuplicate(error)) {
      throw new HttpError(409, "folder_name_taken", "You already have a folder with this name.");
    }
    throw error;
  }
}

export function folderRoutes(db: Db) {
  const router = Router();

  router.get("/", async (_req, res) => {
    const rows = await db
      .select()
      .from(folders)
      .where(eq(folders.userId, currentUser(res).id))
      .orderBy(asc(folders.createdAt), asc(folders.id));
    res.json({ folders: rows.map(toFolder) });
  });

  router.post("/", async (req, res) => {
    const userId = currentUser(res).id;
    const input = createFolderSchema.parse(req.body);
    if ((await db.$count(folders, eq(folders.userId, userId))) >= MAX_FOLDERS) {
      throw new HttpError(409, "folder_limit", `You can have up to ${MAX_FOLDERS} folders.`);
    }
    const [row] = await withUniqueName(
      db
        .insert(folders)
        .values({ ...input, userId })
        .returning(),
    );
    res.status(201).json(toFolder(row!));
  });

  router.patch("/:id", async (req, res) => {
    const id = parseId(req.params.id);
    const changes = updateFolderSchema.parse(req.body);
    const [row] = await withUniqueName(
      db
        .update(folders)
        .set(changes)
        .where(owned(id, currentUser(res).id))
        .returning(),
    );
    if (!row) throw notFound();
    res.json(toFolder(row));
  });

  router.delete("/:id", async (req, res) => {
    const id = parseId(req.params.id);
    const userId = currentUser(res).id;
    await db.transaction(async (tx) => {
      // The documents stay, but no longer belong to a folder.
      await tx
        .update(documents)
        .set({ folderId: null })
        .where(and(eq(documents.folderId, id), eq(documents.userId, userId)));
      const [row] = await tx.delete(folders).where(owned(id, userId)).returning({ id: folders.id });
      if (!row) throw notFound();
    });
    res.status(204).end();
  });

  return router;
}
