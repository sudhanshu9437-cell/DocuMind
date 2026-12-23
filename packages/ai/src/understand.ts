import {
  DATE_ORDER,
  DOCUMENT_TYPES,
  findDates,
  isIsoDate,
  maskGovernmentIds,
  maskToLast4,
  maskValue,
  normalizeAmount,
  type DocumentType,
  type ValueType,
} from "@documind/shared";
import type { AiProvider, RawField } from "./provider.ts";
import type { ReadPage } from "./read.ts";

export interface Fact {
  key: string;
  label: string;
  valueType: ValueType;
  rawValue: string;
  normalizedValue: string;
  pageNumber: number | null;
  snippet: string | null;
  boxes: [number, number, number, number][];
  confidence: number;
}
export interface Understanding {
  docType: DocumentType;
  docTypeConfidence: number;
  title: string;
  summary: string;
  facts: Fact[];
  /** The text of every page with ID numbers hidden. This is the only version we store. */
  pages: { number: number; text: string; ocrUsed: boolean }[];
}

/** A fact without evidence, or that fails a check, never gets more confidence than this. */
const DOUBTFUL = 0.3;

export async function understand(
  readPages: ReadPage[],
  provider: AiProvider,
  chosenType?: DocumentType,
): Promise<Understanding> {
  // Hide government IDs before the text goes to any AI service.
  const pages = readPages.map((p) => ({ ...p, text: maskGovernmentIds(p.text) }));
  const { docType, confidence } = chosenType
    ? { docType: chosenType, confidence: 1 }
    : await provider.classify(pages);
  const extraction = await provider.extract(docType, pages);
  const facts = checkFacts(docType, extraction.fields, pages);

  // Account and policy numbers are only known now, so hide them everywhere in a second pass.
  const numbers = extraction.fields
    .filter((f) => typeOf(docType, f) === "id_masked")
    .map((f) => f.value);
  const hide = (text: string) =>
    numbers.reduce((result, number) => maskValue(result, number), maskGovernmentIds(text));

  return {
    docType,
    docTypeConfidence: confidence,
    title: hide(extraction.title).trim().slice(0, 120) || DOCUMENT_TYPES[docType].label,
    summary: hide(extraction.summary).trim().slice(0, 1000),
    facts: facts.map((f) => ({
      ...f,
      snippet: f.snippet && hide(f.snippet),
      ...(f.valueType === "text" && {
        rawValue: hide(f.rawValue),
        normalizedValue: hide(f.normalizedValue),
      }),
    })),
    pages: pages.map(({ number, text, ocrUsed }) => ({ number, text: hide(text), ocrUsed })),
  };
}

const typeOf = (docType: DocumentType, field: RawField): ValueType | undefined =>
  DOCUMENT_TYPES[docType].fields[field.key]?.type ?? (docType === "other" ? field.type : undefined);

/** The code, not the model, decides whether a fact is well formed and really on the page. */
export function checkFacts(
  docType: DocumentType,
  fields: RawField[],
  pages: Pick<ReadPage, "number" | "text" | "items">[],
): Fact[] {
  const facts = new Map<string, Fact>();
  for (const field of fields) {
    const definition = DOCUMENT_TYPES[docType].fields[field.key];
    const valueType = typeOf(docType, field);
    if (!valueType || facts.has(field.key) || facts.size >= 20) continue;
    const normalizedValue = normalize(valueType, field.value);
    if (!normalizedValue) continue;

    const evidence = findEvidence(field, pages);
    let confidence = Math.min(1, Math.max(0, field.confidence));
    if (!evidence || !supports(valueType, normalizedValue, field.value, evidence.snippet)) {
      confidence = Math.min(confidence, DOUBTFUL);
    }
    facts.set(field.key, {
      key: field.key.slice(0, 60),
      label: definition?.label ?? (field.label?.trim().slice(0, 60) || "Fact"),
      valueType,
      rawValue: valueType === "id_masked" ? normalizedValue : field.value.slice(0, 300),
      normalizedValue,
      pageNumber: evidence?.page ?? null,
      snippet: evidence?.snippet ?? null,
      boxes: evidence?.boxes ?? [],
      confidence,
    });
  }
  for (const [first, second] of DATE_ORDER) {
    const a = facts.get(first);
    const b = facts.get(second);
    if (a && b && a.normalizedValue > b.normalizedValue) {
      a.confidence = Math.min(a.confidence, DOUBTFUL);
      b.confidence = Math.min(b.confidence, DOUBTFUL);
    }
  }
  return [...facts.values()];
}

/** Also used when a person edits a fact. Returns null if the value is not valid. */
export function normalize(type: ValueType, value: string): string | null {
  const trimmed = value.trim();
  if (type === "date") return isIsoDate(trimmed) ? trimmed : (findDates(trimmed)[0]?.iso ?? null);
  if (type === "amount") return normalizeAmount(trimmed);
  if (type === "id_masked") return /[\p{L}\p{N}]{2}/u.test(trimmed) ? maskToLast4(trimmed) : null;
  return trimmed.slice(0, 300) || null;
}

function supports(type: ValueType, normalized: string, raw: string, snippet: string): boolean {
  if (type === "date") return findDates(snippet).some((d) => d.iso === normalized);
  const squash = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
  if (type === "amount") {
    const numbers = snippet.match(/\d[\d,]*(?:\.\d{1,2})?/g) ?? [];
    return numbers.some((n) => normalizeAmount(n) === normalized);
  }
  return squash(snippet).includes(squash(raw).slice(-12));
}

function findEvidence(field: RawField, pages: Pick<ReadPage, "number" | "text" | "items">[]) {
  const ordered = [...pages].sort(
    (a, b) => Number(b.number === field.page) - Number(a.number === field.page),
  );
  for (const wanted of [field.snippet, field.value]) {
    if (wanted.replace(/\s/g, "").length < 3) continue;
    for (const page of ordered) {
      const found = locate(page.text, wanted.slice(0, 300));
      if (!found) continue;
      // When only the value matched, show the whole line so it makes sense.
      const lineStart = page.text.lastIndexOf("\n", found.start - 1) + 1;
      const lineEnd = (page.text.indexOf("\n", found.end) + 1 || page.text.length + 1) - 1;
      const snippet =
        wanted === field.snippet
          ? page.text.slice(found.start, found.end)
          : page.text.slice(lineStart, lineEnd).slice(0, 200);
      return { page: page.number, snippet: snippet.trim(), boxes: boxesFor(page.items, found) };
    }
  }
  return null;
}

/** Finds text on a page while ignoring differences in spaces and letter case. */
export function locate(text: string, wanted: string): { start: number; end: number } | null {
  const positions: number[] = [];
  let squeezed = "";
  for (let i = 0; i < text.length; i++) {
    if (/\s/.test(text[i]!)) continue;
    squeezed += text[i]!.toLowerCase().length === 1 ? text[i]!.toLowerCase() : text[i]!;
    positions.push(i);
  }
  const needle = wanted.replace(/\s/g, "").toLowerCase();
  const at = needle ? squeezed.indexOf(needle) : -1;
  if (at < 0) return null;
  return { start: positions[at]!, end: positions[at + needle.length - 1]! + 1 };
}

function boxesFor(items: ReadPage["items"], range: { start: number; end: number }) {
  const round = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 10_000) / 10_000;
  return items
    .filter((i) => i.start < range.end && i.end > range.start && i.end > i.start)
    .slice(0, 20)
    .map(({ start, end, box: [x, y, width, height] }): [number, number, number, number] => {
      // Cut the box to the matching part. Letters differ in width, so this is approximate.
      const from = Math.max(0, range.start - start) / (end - start);
      const to = Math.min(end - start, range.end - start) / (end - start);
      return [round(x + width * from), round(y), round(width * (to - from)), round(height)];
    });
}
