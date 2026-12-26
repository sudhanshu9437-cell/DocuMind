import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import {
  DOCUMENT_TYPES,
  findDates,
  formatAmount,
  formatDate,
  normalizeAmount,
  type DocumentType,
  type ValueType,
} from "@documind/shared";
import type { Worker } from "tesseract.js";
import {
  AiUnavailableError,
  EMBEDDING_DIMENSIONS,
  type AiProvider,
  type PageText,
  type RawAnswer,
  type RawField,
  type Source,
} from "./provider.ts";

/**
 * Works without any AI service: keyword rules for typical English documents and Tesseract
 * for photos. It is much weaker than a real model, but it is free, private and predictable,
 * so tests and CI use it too.
 */
export function createLocalProvider(): AiProvider {
  let ocr: Promise<Worker> | undefined;

  async function getOcr() {
    const { createWorker } = await import("tesseract.js");
    const data = createRequire(import.meta.url)("@tesseract.js-data/eng") as {
      langPath: string;
      gzip: boolean;
    };
    return createWorker("eng", 1, { ...data, cacheMethod: "none" });
  }

  return {
    embeddingModel: "local-hash-1",

    async readImage(jpeg) {
      ocr ??= getOcr();
      const { data } = await (await ocr).recognize(Buffer.from(jpeg));
      // Low confidence means Tesseract is guessing at noise.
      return data.confidence < 30 ? "" : data.text.trim();
    },

    classify: async (pages) => classify(pages),
    extract: async (docType, pages) => {
      const fields = docType === "other" ? genericFields(pages) : labelledFields(docType, pages);
      return { ...describe(docType, pages, fields), fields };
    },
    answer: async ({ question, sources }) => answer(question, sources),
    explain: async () => {
      throw new AiUnavailableError("Explanations need an AI service");
    },
    embed: async (texts) => texts.map(hashVector),
    usage: () => ({ input: 0, output: 0 }),
    close: async () => {
      await (await ocr)?.terminate();
    },
  };
}

// --- Type detection ---

const KEYWORDS: Record<Exclude<DocumentType, "other">, RegExp[]> = {
  electricity_bill: [
    /electricity|bijli|vidyut/i,
    /\b(discom|tpcodl|tpnodl|tpsodl|tpwodl|bescom|msedcl|bses|cesc|power distribution)\b/i,
    /units? consumed|\bkwh\b|meter reading/i,
    /consumer (no|number)/i,
  ],
  health_insurance: [
    /health (insurance|policy)|mediclaim/i,
    /sum insured/i,
    /hospitali[sz]ation|cashless/i,
    /insured (person|member)s?/i,
  ],
  life_insurance: [
    /life insurance|\bLIC\b|jeevan/i,
    /sum assured/i,
    /maturity/i,
    /premium due|next premium/i,
  ],
  vehicle_document: [
    /pollution under control|\bPUCC?\b/i,
    /(motor|vehicle|car|two.?wheeler) (insurance|policy)/i,
    /registration (no|number|mark)|vehicle (no|number)/i,
    /chassis|engine (no|number)/i,
  ],
  aadhaar_card: [
    /\ba+dh?a+r\b/i,
    /unique identification|uidai|government of india/i,
    /•{4} ?•{4} ?\d{4}/,
    /\b(male|female|dob|year of birth|date of birth)\b/i,
  ],
  pan_card: [
    /income tax department/i,
    /permanent account number/i,
    /•{6}\d{3}[A-Z]/,
    /father['’]?s name/i,
  ],
  identity_document: [
    /passport|driving licen[cs]e|voter|elector/i,
    /republic of india|election commission|transport department|union of india/i,
    /date of (issue|expiry)|valid (till|until)/i,
    /nationality|place of birth|blood group|class of vehicle/i,
  ],
  marksheet: [
    /mark ?sheet|statement of marks|grade (card|sheet)|\bresult\b/i,
    /roll (no|number)/i,
    /\bboard\b|university|examination|semester/i,
    /\b(cgpa|sgpa|percentage|marks obtained|total marks)\b/i,
  ],
  warranty: [
    /warranty/i,
    /warranty (card|period|certificate|valid)/i,
    /date of purchase|purchase date/i,
    /serial (no|number)|dealer|retailer/i,
  ],
};

function classify(pages: PageText[]) {
  const text = pages
    .slice(0, 5)
    .map((p) => p.text)
    .join("\n");
  const scores = Object.entries(KEYWORDS)
    .map(([type, patterns]) => ({
      docType: type as DocumentType,
      score: patterns.filter((p) => p.test(text)).length,
    }))
    .sort((a, b) => b.score - a.score);
  const [best, second] = scores;
  if (!best || best.score < 2 || best.score === second?.score) {
    return { docType: "other" as const, confidence: 0.5 };
  }
  return { docType: best.docType, confidence: Math.min(0.9, 0.4 + best.score * 0.15) };
}

// --- Facts ---

const LABELS: Record<string, string> = {
  provider: "supplier|provider|distribution company",
  consumer_number: "consumer (?:no|number|id)|ca (?:no|number)",
  bill_date: "bill(?:ing)? date|date of bill",
  billing_period: "bill(?:ing)? period",
  units_consumed: "units? consumed|consumption",
  amount_due: "(?:total |net )?amount (?:due|payable)|bill amount|total payable",
  due_date: "due date|pay(?:ment)? (?:by|due)(?: date)?|last date",
  insurer: "insurer|insurance company|issued by",
  policy_number: "policy (?:no|number)",
  insured_persons: "insured (?:person|member)s?|members? covered",
  sum_insured: "sum insured",
  premium: "(?:total |gross )?premium(?: paid| amount)?",
  start_date: "(?:policy )?start date|valid from|period from|commencement date",
  expiry_date:
    "expiry date|(?:policy )?end date|valid (?:until|till|upto|up to)|expires on|renewal date",
  premium_amount: "(?:instal?lment )?premium(?: amount)?",
  premium_frequency: "(?:premium )?(?:mode|frequency)(?: of payment)?",
  next_premium_due_date: "next premium(?: due)?(?: date| on)?|premium due(?: date| on)?",
  maturity_date: "(?:date of )?maturity(?: date)?",
  vehicle_number: "(?:vehicle|registration) (?:no|number|mark)",
  document_kind: "certificate type|document type|policy type",
  issuer: "insurer|issued by|test(?:ing)? cent(?:re|er)|insurance company",
  valid_from: "valid from|start date|date of test|issue date",
  valid_until: "valid (?:until|till|upto|up to)|expiry date|end date",
  product: "product(?: name)?|item|model",
  brand: "brand|manufacturer|make",
  purchase_date: "(?:date of purchase|purchase date|invoice date)",
  warranty_end_date:
    "warranty (?:ends?|expir(?:y|es)|valid (?:until|till|upto|up to))(?: date| on)?",
  seller: "seller|dealer|retailer|sold by",
  invoice_number: "invoice (?:no|number)",
  name: "(?:student(?:['’]s)? |candidate(?:['’]s)? )?name(?: of (?:the )?(?:student|candidate))?",
  fathers_name: "father['’]?s name",
  date_of_birth: "date of birth|dob",
  gender: "gender|sex",
  address: "address",
  aadhaar_number: "(?:your )?a+dh?a+r(?: (?:no|number))?",
  pan_number: "permanent account number(?: card)?|pan(?: (?:no|number))?",
  id_number: "(?:passport|licen[cs]e|dl|epic|voter id|id) (?:no|number)",
  issue_date: "(?:date of issue|issue date)",
  exam: "exam(?:ination)?",
  board: "board|university",
  roll_number: "roll (?:no|number)",
  exam_year: "year(?: of (?:passing|examination))?",
  total_marks: "total marks|grand total|marks obtained",
  percentage: "percentage|cgpa|sgpa",
  result: "result",
};

function readValue(type: ValueType, text: string): string | null {
  const start = text.replace(/^[\s:.\-–—#]+/, "");
  if (type === "date") {
    const [first] = findDates(start);
    return first && first.index < 12 ? first.iso : null;
  }
  if (type === "amount") {
    const match = /^(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d{1,2})?)(?!\d*[-/]\d)/i.exec(start);
    return match ? normalizeAmount(match[1]!) : null;
  }
  if (type === "id_masked") {
    const match = /^[A-Z0-9•][A-Z0-9•/ -]{3,}[A-Z0-9]/i.exec(start.split(/\s{2,}/)[0]!);
    return match && /\d/.test(match[0]) ? match[0] : null;
  }
  const value = start.split(/\s{2,}|\t/)[0]!.trim();
  return value.length >= 2 && value.length <= 80 ? value : null;
}

function labelledFields(docType: DocumentType, pages: PageText[]): RawField[] {
  const fields: RawField[] = [];
  for (const [key, { type }] of Object.entries(DOCUMENT_TYPES[docType].fields)) {
    const label = new RegExp(`(?:^|\\s)(?:${LABELS[key]})\\.?(?=\\s*[:.\\-–]|\\s|$)`, "i");
    search: for (const page of pages) {
      const lines = page.text.split("\n");
      for (const [i, line] of lines.entries()) {
        const match = label.exec(line);
        if (!match) continue;
        const rest = line.slice(match.index + match[0].length);
        // Free text needs a clear "Label: value", otherwise any sentence would match.
        if (type === "text" && !/^\s*[:\-–]/.test(rest)) continue;
        const same = readValue(type, rest);
        const next = same || rest.trim() ? null : readValue(type, lines[i + 1] ?? "");
        const value = same ?? next;
        if (!value) continue;
        const snippet = (same ? line : `${line}\n${lines[i + 1]}`).trim().slice(0, 150);
        fields.push({ key, value, page: page.number, snippet, confidence: same ? 0.75 : 0.6 });
        break search;
      }
    }
  }
  return fields;
}

function genericFields(pages: PageText[]): RawField[] {
  const fields: RawField[] = [];
  const count = { date: 0, amount: 0 };
  const add = (type: "date" | "amount", value: string, page: number, line: string, at: number) => {
    if (count[type] >= 5 || fields.some((f) => f.value === value)) return;
    count[type]++;
    const before = line
      .slice(0, at)
      .replace(/[\s:.\-–]+$/, "")
      .trim();
    fields.push({
      key: `${type}_${count[type]}`,
      label:
        before.length >= 3 && before.length <= 40 ? before : type === "date" ? "Date" : "Amount",
      type,
      value,
      page,
      snippet: line.trim().slice(0, 150),
      confidence: 0.6,
    });
  };
  for (const page of pages) {
    for (const line of page.text.split("\n")) {
      for (const date of findDates(line)) add("date", date.iso, page.number, line, date.index);
      for (const m of line.matchAll(/(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/gi)) {
        const value = normalizeAmount(m[1]!);
        if (value) add("amount", value, page.number, line, m.index);
      }
    }
  }
  return fields;
}

function describe(docType: DocumentType, pages: PageText[], fields: RawField[]) {
  const value = (key: string) => fields.find((f) => f.key === key)?.value;
  const label = DOCUMENT_TYPES[docType].label;
  const firstLine = pages[0]?.text
    .split("\n")
    .map((l) => l.trim())
    .find((l) => /\p{L}{3}/u.test(l));
  const from = value("provider") ?? value("insurer") ?? value("issuer") ?? value("brand");
  const name = value("product") ?? value("vehicle_number") ?? from;
  const title =
    docType === "other"
      ? (firstLine?.slice(0, 60) ?? label)
      : [value("document_kind") ?? label, name].filter(Boolean).join(", ");
  const facts = fields.flatMap((f) => {
    const definition = DOCUMENT_TYPES[docType].fields[f.key] ?? { label: f.label, type: f.type };
    if (definition.type === "date") return [`${definition.label}: ${formatDate(f.value)}`];
    if (definition.type === "amount") return [`${definition.label}: ${formatAmount(f.value)}`];
    return [];
  });
  const intro = `${docType === "other" ? "Document" : label}${from ? ` from ${from}` : ""}.`;
  return { title, summary: [intro, ...facts.slice(0, 4).map((f) => `${f}.`)].join(" ") };
}

// --- Questions ---

const STOP_WORDS = new Set(
  "a an and are at be by can did do does for from has have how i in is it its me my of on or our please should tell that the their there this to was we what when where which who whose will with you your much many long about s".split(
    " ",
  ),
);
/** Words people use for the same thing, reduced to one. */
const SAME: [RegExp, string][] = [
  [/^(expir\w*|end|ends|ending|renew\w*|until|till|laps\w*)$/, "expiry"],
  [/^(due|pay|payable|payment|deadline|last)$/, "due"],
  [/^(amount|cost|price|total|money|rupees|rs)$/, "amount"],
  [/^(bijli|electric|electricity|power|light)$/, "electricity"],
  [/^(papa|father|dad|daddy|baba)$/, "papa"],
  [/^(maa|ma|mother|mom|mummy|mum)$/, "maa"],
  [/^(vehicle|car|bike|scooter|scooty)$/, "vehicle"],
  [/^(bought|buy|purchased?)$/, "purchase"],
  [/^(puc|pucc|pollution)$/, "puc"],
];

export function keywords(text: string): string[] {
  const words =
    text
      .toLowerCase()
      .replace(/['’]s\b/g, "")
      .match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  const kept = words
    .filter((w) => !STOP_WORDS.has(w))
    .map((w) => SAME.find(([p]) => p.test(w))?.[1] ?? w.replace(/(?<=\w{3})s$/, ""));
  return [...new Set(kept)];
}

function answer(question: string, sources: Source[]): RawAnswer {
  const none: RawAnswer = { found: false, answer: "", citations: [] };
  const wanted = keywords(question);
  if (wanted.length === 0) return none;
  const asksDate = /\b(when|date|day)\b/i.test(question);
  const asksAmount = /\bhow much\b|\b(amount|cost|price|premium)\b/i.test(question);

  // A list of papers only answers a request for a paper, not a question about what is in it.
  const asksPaper = /\b(show|open|find|list|which|documents?|papers?)\b/i.test(question);
  const scored = sources
    .filter((source) => source.kind !== "document" || asksPaper)
    .map((source) => {
      const have = new Set(keywords(`${source.documentTitle} ${source.text}`));
      const share = wanted.filter((w) => have.has(w)).length / wanted.length;
      const fits =
        (asksDate && findDates(source.text).length > 0) ||
        (asksAmount && /₹|rs\.? ?\d/i.test(source.text));
      const rightKind = !asksDate && !asksAmount ? true : fits;
      return { source, score: share + (source.kind === "fact" ? 0.05 : 0), rightKind };
    })
    .filter((s) => s.rightKind && s.score >= 0.65)
    .sort((a, b) => b.score - a.score);
  const best = scored[0]?.source;
  if (!best) return none;

  if (best.kind === "document") {
    return {
      found: true,
      answer: `I found “${best.documentTitle}”.`,
      citations: [{ sourceId: best.id, quote: best.text }],
    };
  }
  if (best.kind === "fact") {
    return {
      found: true,
      answer: `${best.text}.`,
      citations: [{ sourceId: best.id, quote: best.text }],
    };
  }
  const line = best.text
    .split("\n")
    .map((text) => ({ text: text.trim(), hits: keywords(text).filter((w) => wanted.includes(w)) }))
    .sort((a, b) => b.hits.length - a.hits.length)[0];
  if (!line || line.hits.length === 0) return none;
  return {
    found: true,
    answer: `The document says: “${line.text}”`,
    citations: [{ sourceId: best.id, quote: line.text }],
  };
}

/** A simple bag-of-words vector. Similar words give similar vectors, meaning is not understood. */
function hashVector(text: string): number[] {
  const vector = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  for (const word of keywords(text)) {
    const hash = createHash("md5").update(word).digest();
    vector[hash.readUInt16BE(0) % EMBEDDING_DIMENSIONS]! += hash[2]! & 1 ? 1 : -1;
  }
  const length = Math.hypot(...vector);
  // A zero vector has no direction, which cosine distance cannot handle.
  if (length === 0) vector[0] = 1;
  return length === 0 ? vector : vector.map((v) => v / length);
}
