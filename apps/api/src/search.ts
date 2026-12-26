import { AiUnavailableError, keywords, type AiProvider, type Source } from "@documind/ai";
import { schema, type Db } from "@documind/db";
import {
  DOCUMENT_TYPES,
  formatAmount,
  formatDate,
  type DocumentType,
  type ValueType,
} from "@documind/shared";
import { and, desc, eq, ne, sql } from "drizzle-orm";

const { extractedFields, documents, folders } = schema;
const MAX_FACTS = 40;
const MAX_PASSAGES = 8;
const MAX_DOCUMENTS = 25;

/** A fact in words, such as "Due date: 15 Jan 2027". */
export function factText(fact: { label: string; valueType: ValueType; normalizedValue: string }) {
  const { label, valueType: type, normalizedValue: value } = fact;
  const shown =
    type === "date" ? formatDate(value) : type === "amount" ? formatAmount(value) : value;
  return `${label}: ${shown}`;
}

/**
 * Collects what an answer may be based on: the user's facts first, then matching passages.
 * Every query filters on user_id inside SQL, before any text can reach the AI.
 */
export async function findSources(
  db: Db,
  ai: Pick<AiProvider, "embed" | "embeddingModel">,
  input: { userId: string; documentId: string | null; question: string; context: string },
): Promise<Source[]> {
  const search = `${input.context} ${input.question}`.trim();
  const passages = await findPassages(db, ai, input, search);
  const related = new Set(passages.map((p) => p.documentId));
  const [facts, papers] = await Promise.all([
    findFacts(db, input, search, related),
    findDocuments(db, input, search, related),
  ]);
  return [...facts, ...passages, ...papers].map((source, i) => ({ ...source, id: `S${i + 1}` }));
}

type Unnumbered = Omit<Source, "id">;
interface Scope {
  userId: string;
  documentId: string | null;
}

/**
 * `related` holds documents that were found by meaning. Their facts come first too, because the
 * words of a Hindi or Odia question never match our English labels.
 */
async function findFacts(
  db: Db,
  scope: Scope,
  search: string,
  related: Set<string>,
): Promise<Unnumbered[]> {
  const rows = await db
    .select({ field: extractedFields, doc: documents, folderName: folders.name })
    .from(extractedFields)
    .innerJoin(documents, eq(documents.id, extractedFields.documentId))
    .leftJoin(folders, eq(folders.id, documents.folderId))
    .where(
      and(
        eq(extractedFields.userId, scope.userId),
        eq(documents.userId, scope.userId),
        ne(extractedFields.status, "rejected"),
        eq(documents.status, "ready"),
        scope.documentId ? eq(documents.id, scope.documentId) : undefined,
      ),
    )
    .limit(3000);

  const wanted = keywords(search);
  return rows
    .map(({ field, doc, folderName }) => {
      const type = DOCUMENT_TYPES[doc.docType as DocumentType]?.label;
      const fact = factText(field);
      const source: Unnumbered = {
        kind: "fact",
        documentId: doc.id,
        documentTitle: folderName ? `${doc.title} (${folderName})` : doc.title,
        page: field.pageNumber,
        text: `${[folderName, type].filter(Boolean).join(", ")}, ${fact}`,
        snippet: field.editedByUser ? `${fact} (corrected by you)` : (field.snippet ?? fact),
        confirmed: field.status === "confirmed",
      };
      const have = new Set(keywords(`${source.documentTitle} ${source.text}`));
      const score =
        wanted.filter((w) => have.has(w)).length +
        (source.confirmed ? 0.5 : 0) +
        (related.has(doc.id) ? 1 : 0);
      return { source, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_FACTS)
    .map(({ source }) => source);
}

/** The papers themselves, for "Show me Maa's marksheet" and "What do I have for the car?". */
async function findDocuments(
  db: Db,
  scope: Scope,
  search: string,
  related: Set<string>,
): Promise<Unnumbered[]> {
  const rows = await db
    .select({ doc: documents, folderName: folders.name })
    .from(documents)
    .leftJoin(folders, eq(folders.id, documents.folderId))
    .where(
      and(
        eq(documents.userId, scope.userId),
        eq(documents.status, "ready"),
        scope.documentId ? eq(documents.id, scope.documentId) : undefined,
      ),
    )
    .orderBy(desc(documents.createdAt))
    .limit(500);
  const wanted = keywords(search);
  return rows
    .map(({ doc, folderName }) => {
      const type = DOCUMENT_TYPES[doc.docType as DocumentType]?.label ?? "Document";
      const source: Unnumbered = {
        kind: "document",
        documentId: doc.id,
        documentTitle: folderName ? `${doc.title} (${folderName})` : doc.title,
        page: null,
        text: `${type}: ${doc.title}. ${folderName ? `In the folder ${folderName}` : "In no folder"}.`,
        confirmed: true,
      };
      const have = new Set(keywords(source.text));
      const score = wanted.filter((w) => have.has(w)).length + (related.has(doc.id) ? 0.5 : 0);
      return { source, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_DOCUMENTS)
    .map(({ source }) => source);
}

/** Combines word search and meaning search. A passage that both find comes first. */
async function findPassages(
  db: Db,
  ai: Pick<AiProvider, "embed" | "embeddingModel">,
  scope: Scope,
  search: string,
): Promise<Unnumbered[]> {
  // Without a vector the search still works by words, which is better than no answer.
  const vector = await ai.embed([search], "query").then(
    ([first]) => first ?? null,
    (error: unknown) => {
      if (error instanceof AiUnavailableError) return null;
      throw error;
    },
  );
  // Any word may match. Only letters and digits are kept, so this is always a valid query.
  const words = (search.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).slice(0, 40);
  const anyWord = words.join(" | ");
  const inScope = sql`c.user_id = ${scope.userId} and d.status = 'ready'
    ${scope.documentId ? sql`and c.document_id = ${scope.documentId}` : sql``}`;

  const rows = await db.transaction(async (tx) => {
    // Without this an index scan can stop early and miss the user's own rows.
    await tx.execute(sql`set local hnsw.iterative_scan = strict_order`);
    return tx.execute<{
      document_id: string;
      title: string;
      folder: string | null;
      page_number: number;
      content: string;
    }>(sql`
      with by_word as (
        select c.id, row_number() over (order by ts_rank(c.tsv, q.query) desc, c.id) as rank
        from chunks c join documents d on d.id = c.document_id,
          to_tsquery('simple', ${anyWord}) as q(query)
        where ${inScope} and c.tsv @@ q.query
        order by rank limit 30
      ), nearest as (
        select c.id, c.embedding <=> ${vector && JSON.stringify(vector)}::vector as distance
        from chunks c join documents d on d.id = c.document_id
        where ${inScope} and c.embedding_model = ${ai.embeddingModel} and ${vector !== null}
        order by distance limit 30
      ), by_meaning as (
        select id, row_number() over (order by distance) as rank from nearest
      ), best as (
        select id, sum(1.0 / (60 + rank)) as score
        from (select * from by_word union all select * from by_meaning) both_lists
        group by id order by score desc limit ${MAX_PASSAGES}
      )
      select c.document_id, d.title, f.name as folder, c.page_number, c.content
      from best join chunks c on c.id = best.id
        join documents d on d.id = c.document_id
        left join folders f on f.id = d.folder_id
      where c.user_id = ${scope.userId}
      order by best.score desc`);
  });
  return rows.map((row) => ({
    kind: "passage" as const,
    documentId: row.document_id,
    documentTitle: row.folder ? `${row.title} (${row.folder})` : row.title,
    page: row.page_number,
    text: row.content,
    confirmed: true,
  }));
}
