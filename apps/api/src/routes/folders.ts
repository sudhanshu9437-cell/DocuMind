import { schema, type Db } from "@documind/db";
import {
  createFolderSchema,
  MAX_FOLDERS,
  updateFolderSchema,
  type Folder,
  type FolderList,
} from "@documind/shared";
import { documentPrefix, thumbKey, type Storage } from "@documind/storage";
import { and, asc, eq, isNull, sql, type SQL } from "drizzle-orm";
import { Router } from "express";
import { HttpError, notFound } from "../errors.ts";
import { currentUser } from "../session.ts";
import { isDuplicate, parseId } from "./helpers.ts";

const { folders, documents } = schema;

/** The only way to address one folder: its id AND its owner. */
const owned = (id: string, userId: string) => and(eq(folders.id, id), eq(folders.userId, userId));

/** Folders of one user, with what is inside. */
async function present(db: Db, storage: Storage, userId: string, only?: SQL): Promise<Folder[]> {
  const [rows, contents, due] = await Promise.all([
    db
      .select()
      .from(folders)
      .where(and(eq(folders.userId, userId), only))
      .orderBy(asc(folders.createdAt), asc(folders.id)),
    db.execute<{ folder_id: string; count: number; newest: string[] | null }>(sql`
      select folder_id, count(*)::int as count,
        (array_agg(id::text order by created_at desc) filter (where page_count > 0))[1:3] as newest
      from documents
      where user_id = ${userId} and folder_id is not null and status <> 'pending_upload'
      group by folder_id`),
    db.execute<{ folder_id: string; title: string; due_on: string }>(sql`
      select distinct on (d.folder_id) d.folder_id, r.title, r.due_on::text as due_on
      from reminders r join documents d on d.id = r.document_id
      where r.user_id = ${userId} and d.folder_id is not null
        and r.status not in ('done', 'suggested')
      order by d.folder_id, r.due_on`),
  ]);
  const inside = new Map(contents.map((c) => [c.folder_id, c]));
  const next = new Map(due.map((d) => [d.folder_id, { title: d.title, dueOn: d.due_on }]));
  return Promise.all(
    rows.map(async (row) => ({
      id: row.id,
      name: row.name,
      kind: row.kind,
      createdAt: row.createdAt.toISOString(),
      documentCount: inside.get(row.id)?.count ?? 0,
      thumbnails: await Promise.all(
        (inside.get(row.id)?.newest ?? []).map((id) =>
          storage.signDownload(thumbKey(documentPrefix(userId, id))),
        ),
      ),
      nextDue: next.get(row.id) ?? null,
    })),
  );
}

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

export function folderRoutes({ db, storage }: { db: Db; storage: Storage }) {
  const router = Router();
  const one = async (row: typeof folders.$inferSelect) => {
    const [folder] = await present(db, storage, row.userId, eq(folders.id, row.id));
    if (!folder) throw notFound();
    return folder;
  };

  router.get("/", async (_req, res) => {
    const userId = currentUser(res).id;
    const unfiled = and(
      eq(documents.userId, userId),
      isNull(documents.folderId),
      sql`${documents.status} <> 'pending_upload'`,
    );
    const starred = and(
      eq(documents.userId, userId),
      eq(documents.starred, true),
      sql`${documents.status} <> 'pending_upload'`,
    );
    const [list, unfiledCount, starredCount] = await Promise.all([
      present(db, storage, userId),
      db.$count(documents, unfiled),
      db.$count(documents, starred),
    ]);
    const body: FolderList = { folders: list, unfiledCount, starredCount };
    res.json(body);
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
    res.status(201).json(await one(row!));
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
    res.json(await one(row));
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
