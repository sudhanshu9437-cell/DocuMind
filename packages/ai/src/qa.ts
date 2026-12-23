import type { AiProvider, Question, RawAnswer, Source } from "./provider.ts";
import { locate } from "./understand.ts";

export interface VerifiedAnswer {
  status: "answered" | "not_found";
  answer: string;
  confirmed: boolean;
  citations: { documentId: string; page: number | null; snippet: string }[];
}

export const NOT_FOUND = "I could not find this in your documents.";

/**
 * Asks the model, then checks its answer in code. An answer with a made-up source, quote or
 * number is thrown away. After two failures we say "not found" instead of guessing.
 */
export async function answerQuestion(
  provider: Pick<AiProvider, "answer">,
  question: Question,
): Promise<VerifiedAnswer> {
  const notFound: VerifiedAnswer = {
    status: "not_found",
    answer: NOT_FOUND,
    confirmed: true,
    citations: [],
  };
  if (question.sources.length === 0) return notFound;
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await provider.answer(question);
    if (!raw.found) return notFound;
    const used = verify(raw, question);
    if (!used) continue;
    const seen = new Set<string>();
    return {
      status: "answered",
      answer: raw.answer.trim(),
      confirmed: used.every(({ source }) => source.confirmed),
      citations: used.flatMap(({ source, quote }) => {
        const snippet = (source.snippet ?? quote).slice(0, 300);
        const key = `${source.documentId}:${source.page}:${snippet}`;
        if (seen.has(key)) return [];
        seen.add(key);
        return [{ documentId: source.documentId, page: source.page, snippet }];
      }),
    };
  }
  return notFound;
}

export function verify(
  raw: RawAnswer,
  question: Pick<Question, "sources" | "question">,
): { source: Source; quote: string }[] | null {
  if (!raw.answer.trim() || raw.citations.length === 0) return null;
  const used: { source: Source; quote: string }[] = [];
  for (const { sourceId, quote } of raw.citations) {
    const source = question.sources.find((s) => s.id === sourceId);
    if (!source || !locate(source.text, quote)) return null;
    used.push({ source, quote });
  }
  // Every number in the answer must come from a cited source or from the question itself.
  const known = new Set(
    numbersIn(
      [
        question.question,
        ...used.flatMap(({ source }) => [source.text, source.documentTitle]),
      ].join(" \n "),
    ),
  );
  return numbersIn(raw.answer).every((n) => known.has(n)) ? used : null;
}

/** "₹1,486.00", "०१" and "01" become "1486", "1" and "1", so different spellings match. */
function numbersIn(text: string): string[] {
  const ascii = text.replace(/\p{Nd}/gu, (digit) => {
    const code = digit.codePointAt(0)!;
    // Every script stores its digits 0 to 9 in a row that starts at a multiple of 16, or at 6.
    return code < 128 ? digit : String((code & 0xf) >= 6 ? (code & 0xf) - 6 : code & 0xf);
  });
  return (ascii.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => String(Number(n.replace(/,/g, ""))));
}
