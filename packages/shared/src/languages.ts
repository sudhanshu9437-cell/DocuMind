import { z } from "zod";

/** `letters` matches the script, so we can check that a text really is in that language. */
export const LANGUAGES = {
  en: { name: "English", english: "English", letters: /\p{Script=Latin}/gu },
  hi: { name: "हिन्दी", english: "Hindi", letters: /\p{Script=Devanagari}/gu },
  or: { name: "ଓଡ଼ିଆ", english: "Odia", letters: /\p{Script=Oriya}/gu },
} as const;
export type Language = keyof typeof LANGUAGES;
export const LANGUAGE_KEYS = Object.keys(LANGUAGES) as [Language, ...Language[]];
export const languageSchema = z.enum(LANGUAGE_KEYS);

/** The language most letters belong to. Other scripts count as English. */
export function detectLanguage(text: string): Language {
  const count = (key: Language) => text.match(LANGUAGES[key].letters)?.length ?? 0;
  return LANGUAGE_KEYS.reduce((best, key) => (count(key) > count(best) ? key : best), "en");
}

export const explanationSchema = z.object({
  language: languageSchema,
  overview: z.string(),
  points: z.array(
    z.object({
      heading: z.string(),
      text: z.string(),
      page: z.number().nullable(),
      quote: z.string(),
    }),
  ),
});
export type Explanation = z.infer<typeof explanationSchema>;
/** Null when nothing was written yet, or when it is out of date. */
export const savedExplanationSchema = z.object({ explanation: explanationSchema.nullable() });
export const explainSchema = z.strictObject({ language: languageSchema });
