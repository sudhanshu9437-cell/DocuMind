import { detectLanguage, type Language } from "@documind/shared";
import type { AiProvider, Question, RawAnswer, Source } from "./provider.ts";
import { locate } from "./understand.ts";

export interface VerifiedAnswer {
  status: "answered" | "not_found";
  answer: string;
  confirmed: boolean;
  citations: { documentId: string; page: number | null; snippet: string }[];
}

export const NOT_FOUND: Partial<Record<Language, string>> & { en: string } = {
  en: "I could not find this in your documents.",
  hi: "यह जानकारी आपके दस्तावेज़ों में नहीं मिली।",
  or: "ଏହି ତଥ୍ୟ ଆପଣଙ୍କ ଦଲିଲରେ ମିଳିଲା ନାହିଁ।",
  bn: "এই তথ্য আপনার নথিতে পাওয়া যায়নি।",
  gu: "આ માહિતી તમારા દસ્તાવેજોમાં મળી નથી.",
  kn: "ಈ ಮಾಹಿತಿ ನಿಮ್ಮ ದಾಖಲೆಗಳಲ್ಲಿ ಸಿಗಲಿಲ್ಲ.",
  ml: "ഈ വിവരം നിങ്ങളുടെ രേഖകളിൽ കണ്ടെത്താനായില്ല.",
  pa: "ਇਹ ਜਾਣਕਾਰੀ ਤੁਹਾਡੇ ਦਸਤਾਵੇਜ਼ਾਂ ਵਿੱਚ ਨਹੀਂ ਮਿਲੀ।",
  ta: "இந்தத் தகவல் உங்கள் ஆவணங்களில் கிடைக்கவில்லை.",
  te: "ఈ సమాచారం మీ పత్రాలలో దొరకలేదు.",
  ur: "یہ معلومات آپ کی دستاویزات میں نہیں ملی۔",
};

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
    answer: NOT_FOUND[detectLanguage(question.question)] ?? NOT_FOUND.en,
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

/** Models sometimes leak pieces of JSON into a sentence. Nobody should have to read those. */
export const isPlainText = (text: string) => !/[{}]|\\[nu"]/.test(text);

export function verify(
  raw: RawAnswer,
  question: Pick<Question, "sources" | "question">,
): { source: Source; quote: string }[] | null {
  if (!raw.answer.trim() || !isPlainText(raw.answer) || raw.citations.length === 0) return null;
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
export function numbersIn(text: string): string[] {
  const ascii = text.replace(/\p{Nd}/gu, (digit) => {
    const code = digit.codePointAt(0)!;
    // Every script stores its digits 0 to 9 in a row that starts at a multiple of 16, or at 6.
    return code < 128 ? digit : String((code & 0xf) >= 6 ? (code & 0xf) - 6 : code & 0xf);
  });
  return (ascii.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => String(Number(n.replace(/,/g, ""))));
}
