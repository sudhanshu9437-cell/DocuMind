import { maskToLast4 } from "./mask.ts";

/** ID numbers people ask for. `words` finds the kind in a question or in a printed label. */
export const ID_KINDS = {
  pan: { label: "PAN", words: /\bpan\b|permanent account number|पैन|ପାନ/i },
  aadhaar: { label: "Aadhaar", words: /\ba+dh?a+r\b|आधार|ଆଧାର/i },
  passport: { label: "Passport", words: /\bpassport\b|पासपोर्ट|ପାସପୋର୍ଟ/i },
  voter: { label: "Voter ID", words: /\b(voter|epic|elector'?s?)\b|मतदाता|ଭୋଟର/i },
  licence: { label: "Driving licence", words: /\bdriving\b|\blicen[cs]e\b|\bdl\b|लाइसेंस|ଲାଇସେନ୍ସ/i },
  policy: { label: "Policy", words: /\bpolicy (?:no|num|number|id)\b/i },
  consumer: { label: "Consumer", words: /\bconsumer (?:no|num|number|id)\b/i },
  account: { label: "Account", words: /\b(?:account|a\/c) (?:no|num|number)\b/i },
} as const;
export type IdKind = keyof typeof ID_KINDS;
export const ID_KIND_KEYS = Object.keys(ID_KINDS) as IdKind[];

export const idKindIn = (text: string): IdKind | undefined =>
  ID_KIND_KEYS.find((kind) => ID_KINDS[kind].words.test(text));

/** The check digit of Aadhaar numbers (Verhoeff). Tells them apart from other 12-digit numbers. */
export function isAadhaar(value: string): boolean {
  const digits = value.replace(/\D/g, "");
  if (!/^[2-9]\d{11}$/.test(digits)) return false;
  // Multiplication in the dihedral group D5, and the permutation applied at each position.
  const times = (a: number, b: number) =>
    a < 5 ? (b < 5 ? (a + b) % 5 : 5 + ((a + b) % 5)) : b < 5 ? 5 + ((a - b) % 5) : (a - b + 5) % 5;
  const permute = [1, 5, 7, 6, 2, 8, 3, 0, 9, 4];
  let check = 0;
  [...digits].reverse().forEach((char, i) => {
    let digit = Number(char);
    for (let n = 0; n < i % 8; n++) digit = permute[digit]!;
    check = times(check, digit);
  });
  return check === 0;
}

/** Government ID numbers printed in a text, in full. Bank card numbers are left out on purpose. */
export function findGovernmentIds(text: string): { kind: IdKind; value: string; index: number }[] {
  const all = (kind: IdKind, pattern: RegExp) =>
    [...text.matchAll(pattern)].map((m) => ({ kind, value: m[0], index: m.index }));
  const saysAadhaar =
    ID_KINDS.aadhaar.words.test(text) || /uidai|unique identification/i.test(text);
  return [
    ...all("pan", /\b[A-Z]{5}\d{4}[A-Z]\b/g),
    ...all("aadhaar", /(?<!\d[ -]?)\d{4}([ -]?)\d{4}\1\d{4}(?![ -]?\d)/g).filter(
      ({ value }) => saysAadhaar || isAadhaar(value),
    ),
    ...(/passport/i.test(text) ? all("passport", /\b[A-Z]\d{7}\b/g) : []),
    ...(/voter|elect(?:or|ion)|epic/i.test(text) ? all("voter", /\b[A-Z]{3}\d{7}\b/g) : []),
  ];
}

const escape = (char: string) => char.replace(/[^\p{L}\p{N}]/gu, "\\$&");

/**
 * Puts full numbers back where a text shows them hidden, such as "•••• 234F". When two numbers
 * end the same way it is not clear which one is meant, so both stay hidden.
 */
export function revealNumbers(text: string, numbers: string[]): string {
  const byEnding = new Map<string, string[]>();
  for (const number of new Set(numbers)) {
    const ending = maskToLast4(number).slice(5).toUpperCase();
    byEnding.set(ending, [...(byEnding.get(ending) ?? []), number]);
  }
  let result = text;
  for (const [ending, values] of byEnding) {
    if (values.length !== 1 || ending.length < 4) continue;
    const tail = [...ending].map(escape).join("[\\s/.-]{0,2}");
    const hidden = new RegExp(`•[•\\s/.-]*${tail}(?![\\p{L}\\p{N}])`, "giu");
    result = result.replace(hidden, () => values[0]!);
  }
  return result;
}
