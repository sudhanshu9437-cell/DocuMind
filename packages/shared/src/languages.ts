import { z } from "zod";

/**
 * English and the 22 languages of the Eighth Schedule of the Constitution of India. The keys are
 * the language codes browsers use. When languages share a script, the most spoken one comes first.
 */
export const LANGUAGES = {
  en: { name: "English", english: "English", script: "Latin" },
  hi: { name: "हिन्दी", english: "Hindi", script: "Devanagari" },
  bn: { name: "বাংলা", english: "Bengali", script: "Bengali" },
  as: { name: "অসমীয়া", english: "Assamese", script: "Bengali" },
  brx: { name: "बर'", english: "Bodo", script: "Devanagari" },
  doi: { name: "डोगरी", english: "Dogri", script: "Devanagari" },
  gu: { name: "ગુજરાતી", english: "Gujarati", script: "Gujarati" },
  kn: { name: "ಕನ್ನಡ", english: "Kannada", script: "Kannada" },
  ur: { name: "اردو", english: "Urdu", script: "Arabic" },
  ks: { name: "کٲشُر", english: "Kashmiri", script: "Arabic" },
  kok: { name: "कोंकणी", english: "Konkani", script: "Devanagari" },
  mai: { name: "मैथिली", english: "Maithili", script: "Devanagari" },
  ml: { name: "മലയാളം", english: "Malayalam", script: "Malayalam" },
  mni: { name: "ꯃꯤꯇꯩꯂꯣꯟ", english: "Manipuri", script: "Meetei_Mayek" },
  mr: { name: "मराठी", english: "Marathi", script: "Devanagari" },
  ne: { name: "नेपाली", english: "Nepali", script: "Devanagari" },
  or: { name: "ଓଡ଼ିଆ", english: "Odia", script: "Oriya" },
  pa: { name: "ਪੰਜਾਬੀ", english: "Punjabi", script: "Gurmukhi" },
  sa: { name: "संस्कृतम्", english: "Sanskrit", script: "Devanagari" },
  sat: { name: "ᱥᱟᱱᱛᱟᱲᱤ", english: "Santali", script: "Ol_Chiki" },
  sd: { name: "سنڌي", english: "Sindhi", script: "Arabic" },
  ta: { name: "தமிழ்", english: "Tamil", script: "Tamil" },
  te: { name: "తెలుగు", english: "Telugu", script: "Telugu" },
} as const;
export type Language = keyof typeof LANGUAGES;
export const LANGUAGE_KEYS = Object.keys(LANGUAGES) as [Language, ...Language[]];
export const languageSchema = z.enum(LANGUAGE_KEYS);
/** Every language except English and Hindi, in alphabetical order. */
export const OTHER_LANGUAGES: Language[] = LANGUAGE_KEYS.filter(
  (key) => key !== "en" && key !== "hi",
).sort((a, b) => LANGUAGES[a].english.localeCompare(LANGUAGES[b].english));
export const textDirection = (language: Language) =>
  LANGUAGES[language].script === "Arabic" ? "rtl" : "ltr";

/** The script most letters belong to. Scripts we do not know count as Latin. */
function scriptOf(text: string) {
  const scripts = [...new Set(LANGUAGE_KEYS.map((key) => LANGUAGES[key].script))];
  const count = (script: string) =>
    text.match(new RegExp(`\\p{Script=${script}}`, "gu"))?.length ?? 0;
  return scripts.reduce((best, script) => (count(script) > count(best) ? script : best), "Latin");
}
/** The most spoken language that uses these letters, so Marathi counts as Hindi. */
export function detectLanguage(text: string): Language {
  const script = scriptOf(text);
  return LANGUAGE_KEYS.find((key) => LANGUAGES[key].script === script) ?? "en";
}
/** Whether a text uses the letters of a language. */
export const isWrittenIn = (language: Language, text: string) =>
  scriptOf(text) === LANGUAGES[language].script;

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
