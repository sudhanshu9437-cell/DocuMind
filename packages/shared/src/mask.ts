const DOT = "•";

/** Hides letters and digits but keeps the last 4 and all separators, so the length is the same. */
export function maskInPlace(value: string): string {
  let keep = 4;
  return [...value]
    .reverse()
    .map((char) => {
      if (!/[\p{L}\p{N}]/u.test(char)) return char;
      return keep-- > 0 ? char : DOT;
    })
    .reverse()
    .join("");
}

/** How a number is stored and shown: "•••• 4821". */
export function maskToLast4(value: string): string {
  // Dots stand for characters that were hidden earlier, so they count towards the length.
  const plain = value.replace(/[^\p{L}\p{N}•]/gu, "");
  // A very short number would be shown in full, so show less of it.
  return `${DOT.repeat(4)} ${plain.slice(plain.length > 6 ? -4 : -2)}`;
}

/**
 * Hides government ID numbers. The text keeps its length, so positions found in it still
 * match the page. Twelve digits is Aadhaar, sixteen is an Aadhaar virtual ID or a bank card.
 */
export function maskGovernmentIds(text: string): string {
  let result = text
    .replace(/(?<!\d)\d{4}([ -]?)\d{4}\1\d{4}(?:\1\d{4})?(?!\d)/g, maskInPlace)
    .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/g, maskInPlace); // PAN
  if (/passport/i.test(text)) result = result.replace(/\b[A-Z]\d{7}\b/g, maskInPlace);
  if (/voter|elect(?:or|ion)|epic/i.test(text)) {
    result = result.replace(/\b[A-Z]{3}\d{7}\b/g, maskInPlace);
  }
  return result;
}

/** Hides one known number wherever it appears, whatever spaces or dashes it is written with. */
export function maskValue(text: string, value: string): string {
  const chars = [...value.replace(/[^\p{L}\p{N}]/gu, "")];
  if (chars.length < 5) return text;
  return text.replace(new RegExp(chars.join("[\\s/.-]{0,2}"), "giu"), maskInPlace);
}
