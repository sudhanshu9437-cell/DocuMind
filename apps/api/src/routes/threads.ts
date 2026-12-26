import { AiUnavailableError, answerQuestion, type AiProvider } from "@documind/ai";
import { schema, type Db, type Vault } from "@documind/db";
import {
  askSchema,
  createThreadSchema,
  dateIn,
  documentTypeSchema,
  formatDate,
  revealNumbers,
  updateThreadSchema,
  type AskEvent,
  type Message,
  type Thread,
} from "@documind/shared";
import { documentPrefix, thumbKey, type Storage } from "@documind/storage";
import { and, asc, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { Router, type Response } from "express";
import { z } from "zod";
import { HttpError, notFound } from "../errors.ts";
import { answerWithNumber, numbersIn } from "../id-numbers.ts";
import { enforce, type Limits } from "../limits.ts";
import { findSources } from "../search.ts";
import { currentUser } from "../session.ts";
import { smallTalk } from "../small-talk.ts";
import { likePattern, parseId } from "./helpers.ts";

const { chatThreads, chatMessages, documents, folders } = schema;
const NEW_CHAT = "New chat";

/** Chats of one user. A search looks in names and messages, and shows the message it found. */
async function listThreads(
  db: Db,
  userId: string,
  { id, search }: { id?: string; search?: string } = {},
): Promise<Thread[]> {
  const pattern = search && likePattern(search);
  const found = pattern ? sql`(m.content ilike ${pattern}) desc,` : sql``;
  const rows = await db.execute<{
    id: string;
    title: string;
    document_id: string | null;
    document_title: string | null;
    pinned: boolean;
    preview: string | null;
    updated_at: string;
  }>(sql`
    select t.id, t.title, t.document_id, d.title as document_title, t.pinned,
      left(shown.content, 200) as preview,
      coalesce(last.created_at, t.created_at)::text as updated_at
    from chat_threads t
    left join documents d on d.id = t.document_id and d.user_id = t.user_id
    left join lateral (
      select m.created_at from chat_messages m where m.thread_id = t.id
      order by m.created_at desc limit 1) last on true
    left join lateral (
      select m.content from chat_messages m where m.thread_id = t.id
      order by ${found} m.created_at desc limit 1) shown on true
    where t.user_id = ${userId}
      ${id ? sql`and t.id = ${id}` : sql`and last.created_at is not null`}
      ${pattern ? sql`and (t.title ilike ${pattern} or shown.content ilike ${pattern})` : sql``}
    order by t.pinned desc, coalesce(last.created_at, t.created_at) desc
    limit 100`);
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    documentId: row.document_id,
    documentTitle: row.document_title,
    pinned: row.pinned,
    preview: row.preview,
    updatedAt: new Date(row.updated_at).toISOString(),
  }));
}

export function threadRoutes(deps: {
  db: Db;
  ai: AiProvider;
  limits: Limits;
  storage: Storage;
  vault: Vault;
  onError: (error: unknown) => void;
}) {
  const { db, ai, limits, storage, vault } = deps;
  const router = Router();
  const owned = (id: string, userId: string) =>
    and(eq(chatThreads.id, id), eq(chatThreads.userId, userId));

  async function find(id: string, userId: string) {
    const [thread] = await db.select().from(chatThreads).where(owned(id, userId));
    if (!thread) throw notFound();
    return thread;
  }

  async function present(rows: (typeof chatMessages.$inferSelect)[], userId: string) {
    const ids = [...new Set(rows.flatMap((r) => r.citations.map((c) => c.documentId)))];
    const [found, numbers] = await Promise.all([
      ids.length > 0
        ? db
            .select({ doc: documents, folderName: folders.name })
            .from(documents)
            .leftJoin(folders, eq(folders.id, documents.folderId))
            .where(and(eq(documents.userId, userId), inArray(documents.id, ids)))
        : [],
      numbersIn(db, vault, userId, ids),
    ]);
    const cited = new Map(
      await Promise.all(
        found.map(
          async ({ doc, folderName }) =>
            [
              doc.id,
              {
                documentTitle: doc.title,
                docType: documentTypeSchema.nullable().catch(null).parse(doc.docType),
                folderName,
                pageCount: doc.pageCount,
                thumbnailUrl: doc.pageCount
                  ? await storage.signDownload(thumbKey(documentPrefix(userId, doc.id)))
                  : null,
              },
            ] as const,
        ),
      ),
    );
    return rows.map((row): Message => ({
      id: row.id,
      role: row.role,
      // Chats are stored with hidden numbers. The full ones are only added for their owner.
      content:
        row.role === "assistant"
          ? revealNumbers(
              row.content,
              row.citations.flatMap((c) => numbers.get(c.documentId) ?? []),
            )
          : row.content,
      status: row.status,
      confirmed: row.confirmed,
      citations: row.citations.flatMap((c) => {
        const document = cited.get(c.documentId);
        return document ? [{ ...c, ...document }] : [];
      }),
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async function one(id: string, userId: string) {
    const [thread] = await listThreads(db, userId, { id });
    if (!thread) throw notFound();
    return thread;
  }

  router.get("/", async (req, res) => {
    const { q } = z.object({ q: z.string().trim().max(100).optional() }).parse(req.query);
    res.json({ threads: await listThreads(db, currentUser(res).id, { search: q }) });
  });

  router.get("/:id", async (req, res) => {
    res.json(await one(parseId(req.params.id), currentUser(res).id));
  });

  router.post("/", async (req, res) => {
    const userId = currentUser(res).id;
    const { documentId } = createThreadSchema.parse(req.body);
    if (documentId) {
      const mine = and(eq(documents.id, documentId), eq(documents.userId, userId));
      if ((await db.$count(documents, mine)) === 0) throw notFound();
    }
    const [thread] = await db
      .insert(chatThreads)
      .values({ userId, documentId, title: NEW_CHAT })
      .returning();
    res.status(201).json(await one(thread!.id, userId));
  });

  router.patch("/:id", async (req, res) => {
    const id = parseId(req.params.id);
    const userId = currentUser(res).id;
    await db.update(chatThreads).set(updateThreadSchema.parse(req.body)).where(owned(id, userId));
    res.json(await one(id, userId));
  });

  router.delete("/:id", async (req, res) => {
    const deleted = await db
      .delete(chatThreads)
      .where(owned(parseId(req.params.id), currentUser(res).id))
      .returning({ id: chatThreads.id });
    if (deleted.length === 0) throw notFound();
    res.status(204).end();
  });

  const history = (threadId: string, userId: string, before?: Date) =>
    db
      .select()
      .from(chatMessages)
      .where(
        and(
          eq(chatMessages.threadId, threadId),
          eq(chatMessages.userId, userId),
          before && lt(chatMessages.createdAt, before),
        ),
      );

  router.get("/:id/messages", async (req, res) => {
    const userId = currentUser(res).id;
    const thread = await find(parseId(req.params.id), userId);
    const rows = await history(thread.id, userId).orderBy(asc(chatMessages.createdAt)).limit(200);
    res.json({ messages: await present(rows, userId) });
  });

  router.post("/:id/messages", async (req, res) => {
    const user = currentUser(res);
    const thread = await find(parseId(req.params.id), user.id);
    const { question, replaces } = askSchema.parse(req.body);
    const [replaced] = replaces
      ? await db
          .select()
          .from(chatMessages)
          .where(
            and(
              eq(chatMessages.id, replaces),
              eq(chatMessages.threadId, thread.id),
              eq(chatMessages.userId, user.id),
              eq(chatMessages.role, "user"),
            ),
          )
      : [];
    if (replaces && !replaced) throw notFound();
    await enforce(limits.question, user.id);
    const progress = progressTo(res, req.get("Accept"));

    const recent = (
      await history(thread.id, user.id, replaced?.createdAt)
        .orderBy(desc(chatMessages.createdAt))
        .limit(10)
    ).reverse();
    // "And the premium?" only makes sense together with the question before it.
    const isFollowUp = question.split(/\s+/).length <= 5;
    const previous = recent.findLast((m) => m.role === "user")?.content ?? "";
    const context = isFollowUp ? previous : "";
    const asked = new Date();

    async function findAnswer() {
      const reply = smallTalk(question);
      if (reply) {
        return { status: "answered" as const, answer: reply, confirmed: true, citations: [] };
      }
      const scope = { userId: user.id, documentId: thread.documentId, question };
      const number = await answerWithNumber(db, vault, {
        ...scope,
        userName: user.name,
        previous,
      });
      if (number) return number;
      const sources = await findSources(db, ai, { ...scope, context });
      const titles = [...new Set(sources.map((s) => s.documentTitle))];
      progress.send({ type: "reading", documents: titles.slice(0, 3) });
      return answerQuestion(ai, {
        question,
        sources,
        history: recent
          .filter((m) => m.status !== "removed")
          .map(({ role, content }) => ({ role, content: content.slice(0, 1000) })),
        today: formatDate(dateIn(user.timezone)),
      });
    }

    try {
      progress.send({ type: "searching" });
      const result = await findAnswer();
      // "Stop" closes the connection. Then nothing is saved.
      if (res.closed) return;
      progress.finish(await present(await save(result), user.id));
    } catch (error) {
      const known =
        error instanceof AiUnavailableError
          ? new HttpError(503, "ai_unavailable", "We could not answer right now. Try again soon.")
          : error;
      if (!progress.started) throw known;
      if (!(known instanceof HttpError)) deps.onError(known);
      progress.fail(
        known instanceof HttpError ? known.message : "Something went wrong. Please try again.",
      );
    }

    async function save(result: Awaited<ReturnType<typeof findAnswer>>) {
      return db.transaction(async (tx) => {
        // Holds the thread, and notices if it or a cited document was deleted meanwhile.
        const [still] = await tx
          .select({ title: chatThreads.title })
          .from(chatThreads)
          .where(owned(thread.id, user.id))
          .for("update");
        if (!still) throw notFound();
        const cited = [...new Set(result.citations.map((c) => c.documentId))];
        if (cited.length > 0) {
          const existing = await tx
            .select({ id: documents.id })
            .from(documents)
            .where(and(eq(documents.userId, user.id), inArray(documents.id, cited)))
            .for("share");
          if (existing.length !== cited.length) throw notFound();
        }
        if (replaced) {
          await tx
            .delete(chatMessages)
            .where(
              and(
                eq(chatMessages.threadId, thread.id),
                eq(chatMessages.userId, user.id),
                gte(chatMessages.createdAt, replaced.createdAt),
              ),
            );
        }
        // The first question names the chat, also after it was changed.
        const named = replaced && recent.length === 0 && replaced.content.slice(0, 80);
        if (still.title === NEW_CHAT || still.title === named) {
          await tx
            .update(chatThreads)
            .set({ title: question.slice(0, 80) })
            .where(owned(thread.id, user.id));
        }
        const owner = { threadId: thread.id, userId: user.id };
        return tx
          .insert(chatMessages)
          .values([
            { ...owner, role: "user" as const, content: question, createdAt: asked },
            {
              ...owner,
              role: "assistant" as const,
              content: result.answer,
              status: result.status,
              confirmed: result.confirmed,
              citations: result.citations,
              createdAt: new Date(Math.max(Date.now(), asked.getTime() + 1)),
            },
          ])
          .returning();
      });
    }
  });

  return router;
}

/**
 * Apps that ask for it get one JSON object per line while the answer is being found. Everyone else
 * gets a single reply at the end.
 */
function progressTo(res: Response, accept = "") {
  const live = accept.includes("application/x-ndjson");
  const send = (event: AskEvent) => {
    if (!live || res.closed) return;
    if (!res.headersSent) {
      // Tells proxies such as nginx not to hold the lines back.
      res.status(201).set({ "Content-Type": "application/x-ndjson", "X-Accel-Buffering": "no" });
    }
    res.write(`${JSON.stringify(event)}\n`);
  };
  return {
    get started() {
      return res.headersSent;
    },
    send,
    finish(messages: Message[]) {
      if (!live) return void res.status(201).json({ messages });
      send({ type: "done", messages });
      res.end();
    },
    fail(message: string) {
      send({ type: "error", message });
      res.end();
    },
  };
}
