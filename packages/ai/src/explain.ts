import { detectLanguage, type Explanation, type Language } from "@documind/shared";
import type { AiProvider, Source } from "./provider.ts";
import { isPlainText, numbersIn, verify } from "./qa.ts";

/**
 * Explains one document in simple words. Like answers, every point must quote a source and may
 * only use numbers from it. Points that fail are left out. Returns null if nothing reliable is left.
 */
export async function explainDocument(
  provider: Pick<AiProvider, "explain">,
  input: { language: Language; sources: Source[] },
): Promise<Explanation | null> {
  const { language, sources } = input;
  const known = new Set(numbersIn(sources.map((s) => s.text).join("\n")));
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await provider.explain(input);
    const overview = raw.overview.trim();
    const overviewIsGood =
      overview !== "" &&
      isPlainText(overview) &&
      detectLanguage(overview) === language &&
      numbersIn(overview).every((n) => known.has(n));
    if (!overviewIsGood) continue;

    const points = raw.points.slice(0, 8).flatMap(({ heading, text, sourceId, quote }) => {
      const citations = [{ sourceId, quote }];
      const used = verify(
        { found: true, answer: `${heading}\n${text}`, citations },
        { sources, question: "" },
      );
      if (!used || !text.trim() || detectLanguage(text) !== language) return [];
      const { source } = used[0]!;
      return [{ heading, text, page: source.page, quote: source.snippet ?? quote }];
    });
    if (points.length > 0) return { language, overview, points };
  }
  return null;
}
