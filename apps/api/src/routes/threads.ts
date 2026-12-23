import { AiUnavailableError, answerQuestion, type AiProvider } from "@documind/ai";
import { schema, type Db } from "@documind/db";
import {
  askSchema,
  createThreadSchema,
  dateIn,
  formatDate,
  type Message,
  type Thread,
} from "@documind/shared";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { Router } from "express";
import { HttpError, notFound } from "../errors.ts";
import { enforce, type Limits } from "../limits.ts";
import { findSources } from "../search.ts";
import { currentUser } from "../session.ts";
import { parseId } from "./helpers.ts";

const { chatThreads, chatMessages, documents } = schema;
const NEW_CHAT = "New chat";

const toThread = (row: typeof chatThreads.$inferSelect): Thread => ({
  id: row.id,
  title: row.title,
  documentId: row.documentId,
  createdAt: row.createdAt.toISOString(),
});

export function threadRoutes(deps: { db: Db; ai: AiProvider; limits: Limits }) {
  const { db, ai, limits } = deps;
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
    const titles = new Map(
      ids.length > 0
        ? (
            await db
              .select({ id: documents.id, title: documents.title })
              .from(documents)
              .where(and(eq(documents.userId, userId), inArray(documents.id, ids)))
          ).map((d) => [d.id, d.title])
        : [],
    );
    return rows.map((row): Message => ({
      id: row.id,
      role: row.role,
      content: row.content,
      status: row.status,
      confirmed: row.confirmed,
      citations: row.citations.flatMap((c) => {
        const documentTitle = titles.get(c.documentId);
        return documentTitle ? [{ ...c, documentTitle }] : [];
      }),
      createdAt: row.createdAt.toISOString(),
    }));
  }

  router.get("/", async (_req, res) => {
    const rows = await db
      .select()
      .from(chatThreads)
      .where(eq(chatThreads.userId, currentUser(res).id))
      .orderBy(desc(chatThreads.createdAt))
      .limit(50);
    res.json({ threads: rows.map(toThread) });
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
    res.status(201).json(toThread(thread!));
  });

  router.delete("/:id", async (req, res) => {
    const deleted = await db
      .delete(chatThreads)
      .where(owned(parseId(req.params.id), currentUser(res).id))
      .returning({ id: chatThreads.id });
    if (deleted.length === 0) throw notFound();
    res.status(204).end();
  });

  const history = (threadId: string, userId: string) =>
    db
      .select()
      .from(chatMessages)
      .where(and(eq(chatMessages.threadId, threadId), eq(chatMessages.userId, userId)));

  router.get("/:id/messages", async (req, res) => {
    const userId = currentUser(res).id;
    const thread = await find(parseId(req.params.id), userId);
    const rows = await history(thread.id, userId).orderBy(asc(chatMessages.createdAt)).limit(200);
    res.json({ messages: await present(rows, userId) });
  });

  router.post("/:id/messages", async (req, res) => {
    const user = currentUser(res);
    const thread = await find(parseId(req.params.id), user.id);
    const { question } = askSchema.parse(req.body);
    await enforce(limits.question, user.id);

    const recent = (
      await history(thread.id, user.id).orderBy(desc(chatMessages.createdAt)).limit(6)
    ).reverse();
    // "And the premium?" only makes sense together with the question before it.
    const isFollowUp = question.split(/\s+/).length <= 5;
    const context = isFollowUp ? (recent.findLast((m) => m.role === "user")?.content ?? "") : "";
    const asked = new Date();
    let result;
    try {
      const sources = await findSources(db, ai, {
        userId: user.id,
        documentId: thread.documentId,
        question,
        context,
      });
      result = await answerQuestion(ai, {
        question,
        sources,
        history: recent
          .filter((m) => m.status !== "removed")
          .map(({ role, content }) => ({ role, content })),
        today: formatDate(dateIn(user.timezone)),
      });
    } catch (error) {
      if (!(error instanceof AiUnavailableError)) throw error;
      throw new HttpError(503, "ai_unavailable", "We could not answer right now. Try again soon.");
    }

    const rows = await db.transaction(async (tx) => {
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
      if (still.title === NEW_CHAT) {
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
    res.status(201).json({ messages: await present(rows, user.id) });
  });

  return router;
}
