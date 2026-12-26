import { detectLanguage, isWrittenIn, LANGUAGE_KEYS, LANGUAGES } from "@documind/shared";
import { expect, it, vi } from "vitest";
import { answerQuestion, explainDocument, type RawExplanation, type Source } from "../src/index.ts";

const about = { documentId: "d1", documentTitle: "Policy", confirmed: true };
const sources: Source[] = [
  { ...about, id: "F1", kind: "fact", page: 1, text: "Expiry date: 31 Mar 2027" },
  { ...about, id: "P1", kind: "passage", page: 1, text: "Waiting period of 36 months applies." },
];
const point = (text: string, sourceId = "P1", quote = "Waiting period of 36 months") => ({
  heading: "प्रतीक्षा अवधि",
  text,
  sourceId,
  quote,
});
const good = point("पुरानी बीमारी के लिए 36 महीने रुकना होगा।");
const run = (raw: Partial<RawExplanation>) => {
  const explain = vi.fn(async () => ({
    overview: "यह स्वास्थ्य बीमा है। इसे 31 मार्च २०२७ से पहले नया कराएं।",
    points: [good],
    ...raw,
  }));
  return { explain, result: explainDocument({ explain }, { language: "hi", sources }) };
};

it("knows the language from the letters", () => {
  expect(["Pay the bill", "बिल भरें", "ବିଲ୍ ଦିଅନ୍ତୁ", "123"].map(detectLanguage)).toEqual([
    "en",
    "hi",
    "or",
    "en",
  ]);
});

it("accepts every language in its own letters only", async () => {
  expect(LANGUAGE_KEYS).toHaveLength(23);
  for (const key of LANGUAGE_KEYS) {
    expect([key, isWrittenIn(key, LANGUAGES[key].name)]).toEqual([key, true]);
    expect(isWrittenIn(key, key === "en" ? "बिल भरें" : "Pay the bill")).toBe(false);
  }
  expect(["கட்டணம்", "بل", "ᱵᱤᱞ", "बिल"].map(detectLanguage)).toEqual(["ta", "ur", "sat", "hi"]);
});

it("keeps points that are proven by the document", async () => {
  expect(await run({}).result).toMatchObject({
    language: "hi",
    points: [{ text: good.text, page: 1, quote: "Waiting period of 36 months" }],
  });
});

it("drops invented numbers, quotes and sources, the wrong language and leaked code", async () => {
  const { result } = run({
    points: [
      point("48 महीने रुकना होगा।"),
      point("36 महीने", "P1", "No waiting period"),
      point("36 महीने", "P9"),
      point("You have to wait 36 months."),
      { ...good, heading: 'प्रतीक्षा अवधि}{"broken"}' },
      good,
    ],
  });
  expect((await result)!.points).toHaveLength(1);
});

it.each([
  { overview: "इसे 30 अप्रैल 2027 से पहले नया कराएं।" },
  { overview: "This is a health policy." },
  { overview: 'यह स्वास्थ्य बीमा है।"}{' },
  { points: [point("48 महीने")] },
])("gives up after two tries instead of showing something wrong", async (raw) => {
  const { explain, result } = run(raw);
  expect(await result).toBeNull();
  expect(explain).toHaveBeenCalledTimes(2);
});

it("says not found in the language of the question", async () => {
  const answer = async () => ({ found: false, answer: "", citations: [] });
  const reply = await answerQuestion(
    { answer },
    { question: "मेरी उड़ान कब है?", sources, history: [], today: "" },
  );
  expect(reply.answer).toContain("नहीं मिली");
});
