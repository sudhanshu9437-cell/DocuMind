import { createHash } from "node:crypto";
import { AiUnavailableError, explainDocument, type AiProvider, type Source } from "@documind/ai";
import { schema, type Db } from "@documind/db";
import { explainSchema, type Explanation, type Language } from "@documind/shared";
import { and, asc, eq, ne } from "drizzle-orm";
import { Router } from "express";
import { HttpError, notFound } from "../errors.ts";
import { enforce, type Limits } from "../limits.ts";
import { factText } from "../search.ts";
import { currentUser } from "../session.ts";
import { parseId } from "./helpers.ts";

const { documents, documentPages, documentExplanations, extractedFields } = schema;

/** Change this when the prompt changes, so old explanations are written again. */
const VERSION = 1;

/** Mounted at /documents, next to the other document routes. */
export function explanationRoutes(deps: { db: Db; ai: AiProvider; limits: Limits }) {
  const { db, ai, limits } = deps;
  const router = Router();

  /** What an explanation is based on, and a fingerprint that changes when any of it does. */
  async function load(documentId: string, userId: string) {
    const [doc] = await db
      .select()
      .from(documents)
      .where(and(eq(documents.id, documentId), eq(documents.userId, userId)));
    if (!doc) throw notFound();
    const facts = await db
      .select()
      .from(extractedFields)
      .where(
        and(
          eq(extractedFields.documentId, documentId),
          eq(extractedFields.userId, userId),
          ne(extractedFields.status, "rejected"),
        ),
      )
      .orderBy(asc(extractedFields.key));
    const inputs = [VERSION, doc.runId, facts.map((f) => [f.key, f.normalizedValue])];
    const basis = createHash("sha256").update(JSON.stringify(inputs)).digest("hex");
    return { doc, facts, basis };
  }

  async function saved(documentId: string, userId: string, language: Language, basis: string) {
    const [row] = await db
      .select({ content: documentExplanations.content })
      .from(documentExplanations)
      .where(
        and(
          eq(documentExplanations.documentId, documentId),
          eq(documentExplanations.userId, userId),
          eq(documentExplanations.language, language),
          eq(documentExplanations.basis, basis),
        ),
      );
    return row?.content ?? null;
  }

  router.get("/:id/explanation", async (req, res) => {
    const userId = currentUser(res).id;
    const id = parseId(req.params.id);
    const { language } = explainSchema.parse(req.query);
    const { basis } = await load(id, userId);
    res.json({ explanation: await saved(id, userId, language, basis) });
  });

  router.post("/:id/explanation", async (req, res) => {
    const userId = currentUser(res).id;
    const id = parseId(req.params.id);
    const { language } = explainSchema.parse(req.body);
    const { doc, facts, basis } = await load(id, userId);
    if (doc.status !== "ready") {
      throw new HttpError(409, "document_busy", "This document has not been read yet.");
    }
    const existing = await saved(id, userId, language, basis);
    if (existing) return void res.json({ explanation: existing });
    await enforce(limits.question, userId);

    const pages = await db
      .select()
      .from(documentPages)
      .where(and(eq(documentPages.documentId, id), eq(documentPages.userId, userId)))
      .orderBy(asc(documentPages.pageNumber));
    const about = { documentId: id, documentTitle: doc.title };
    const sources: Source[] = [
      ...facts.map((f, i) => ({
        ...about,
        id: `F${i + 1}`,
        kind: "fact" as const,
        page: f.pageNumber,
        text: `${factText(f)}${f.editedByUser ? " (corrected by the user)" : ""}`,
        confirmed: f.status === "confirmed",
      })),
      ...pages.map((p) => ({
        ...about,
        id: `P${p.pageNumber}`,
        kind: "passage" as const,
        page: p.pageNumber,
        text: p.text,
        confirmed: true,
      })),
    ];

    let explanation: Explanation | null;
    try {
      explanation = await explainDocument(ai, { language, sources });
    } catch (error) {
      if (!(error instanceof AiUnavailableError)) throw error;
      throw new HttpError(
        503,
        "ai_unavailable",
        "We cannot explain this right now. Try again soon.",
      );
    }
    if (!explanation) {
      throw new HttpError(
        502,
        "explanation_failed",
        "We could not write an explanation that we trust. Please try again.",
      );
    }
    const row = { userId, basis, content: explanation, createdAt: new Date() };
    try {
      await db
        .insert(documentExplanations)
        .values({ documentId: id, language, ...row })
        .onConflictDoUpdate({
          target: [documentExplanations.documentId, documentExplanations.language],
          set: row,
        });
    } catch (error) {
      // The document was deleted while the explanation was being written.
      if ((error as { cause?: { code?: string } }).cause?.code === "23503") throw notFound();
      throw error;
    }
    res.status(201).json({ explanation });
  });

  return router;
}
