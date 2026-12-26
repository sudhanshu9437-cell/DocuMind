import { keywords } from "@documind/ai";
import { schema, type Db, type Vault } from "@documind/db";
import {
  detectLanguage,
  ID_KINDS,
  idKindIn,
  maskGovernmentIds,
  maskToLast4,
  type IdKind,
} from "@documind/shared";
import { and, eq, inArray, like, ne } from "drizzle-orm";

const { idNumbers, documents, documentPages, extractedFields, folders } = schema;

/** Words that say what is wanted, not whose it is. */
const FILLER = new Set(
  "card number no num show give get find need want know send open see copy detail details full complete exact id identity please document paper kindly say provide share latest current user holder and also hi hello".split(
    " ",
  ),
);
const NUMBER_WORDS = /\b(no|num|numbers?|digits?|id)\b|नंबर|नम्बर|संख्या|ନମ୍ବର|ସଂଖ୍ୟା/i;
/** The question is about something else that is printed on the document. */
const OTHER_FACT =
  /\b(names?|birth|dob|dates?|expir\w*|valid\w*|renew\w*|address|gender|issued?|when|where|why|how|age|marks?|premium|amount|due|about|used?|meaning|stand)\b|नाम|जन्म|पता|कब|ନାମ|ଜନ୍ମ|ଠିକଣା|କେବେ/i;

/** Which ID number a question asks for, or null when it is not simply about one. */
export function wantedNumber(
  question: string,
  previous: string,
): { kind: IdKind; who: string[] } | null {
  if (OTHER_FACT.test(question)) return null;
  let kind = idKindIn(question);
  // "And Maa's?" after a question about a number.
  if (
    !kind &&
    question.split(/\s+/).length <= 5 &&
    /^(and|what about|aur|और|ଆଉ)(\s|$)/i.test(question)
  ) {
    if (!OTHER_FACT.test(previous)) kind = idKindIn(previous);
  }
  if (!kind) return null;
  const kindWords = new Set(["pan", "driving", "licence", "license", "policy", "consumer"]);
  const who = keywords(question).filter(
    (word) => !FILLER.has(word) && !kindWords.has(word) && !ID_KINDS[kind].words.test(word),
  );
  const asksNumber = NUMBER_WORDS.test(question);
  // "What is a PAN card" is not a request for one, and a long sentence may ask for anything.
  if (!asksNumber && (/\b(an?|any)\s+(pan|a+dh?a+r|passport)/i.test(question) || who.length > 2)) {
    return null;
  }
  return { kind, who };
}

interface Candidate {
  documentId: string;
  title: string;
  folder: string | null;
  holder: string | null;
  docType: string | null;
  page: number | null;
  /** Masked. The full number is only put in when the answer is sent to its owner. */
  masked: string;
  /** False for documents that were read before full numbers were kept. */
  complete: boolean;
}

const TYPE_OF: Partial<Record<IdKind, string>> = {
  pan: "pan_card",
  aadhaar: "aadhaar_card",
  passport: "identity_document",
  voter: "identity_document",
  licence: "identity_document",
};
const HIDDEN: Partial<Record<IdKind, RegExp>> = {
  pan: /•{6}\d{3}[A-Z]/,
  aadhaar: /(?<![•\d][ -]?)•{4}([ -]?)•{4}\1\d{4}(?!\d)/,
};

async function findCandidates(
  db: Db,
  vault: Vault,
  scope: { userId: string; documentId: string | null },
  kind: IdKind,
): Promise<Candidate[]> {
  const mine = and(
    eq(documents.userId, scope.userId),
    eq(documents.status, "ready"),
    scope.documentId ? eq(documents.id, scope.documentId) : undefined,
  );
  const doc = {
    documentId: documents.id,
    title: documents.title,
    folder: folders.name,
    docType: documents.docType,
  };
  const [stored, facts, pages, holders] = await Promise.all([
    db
      .select({ ...doc, page: idNumbers.pageNumber, sealed: idNumbers.sealed })
      .from(idNumbers)
      .innerJoin(documents, eq(documents.id, idNumbers.documentId))
      .leftJoin(folders, eq(folders.id, documents.folderId))
      .where(and(mine, eq(idNumbers.userId, scope.userId), eq(idNumbers.kind, kind)))
      .limit(100),
    db
      .select({ ...doc, page: extractedFields.pageNumber, value: extractedFields.normalizedValue })
      .from(extractedFields)
      .innerJoin(documents, eq(documents.id, extractedFields.documentId))
      .leftJoin(folders, eq(folders.id, documents.folderId))
      .where(
        and(
          mine,
          eq(extractedFields.key, `${kind}_number`),
          eq(extractedFields.valueType, "id_masked"),
          ne(extractedFields.status, "rejected"),
        ),
      )
      .limit(100),
    HIDDEN[kind]
      ? db
          .select({ ...doc, page: documentPages.pageNumber, text: documentPages.text })
          .from(documentPages)
          .innerJoin(documents, eq(documents.id, documentPages.documentId))
          .leftJoin(folders, eq(folders.id, documents.folderId))
          .where(and(mine, like(documentPages.text, "%••••%")))
          .limit(200)
      : [],
    db
      .select({ documentId: extractedFields.documentId, name: extractedFields.normalizedValue })
      .from(extractedFields)
      .where(
        and(
          eq(extractedFields.userId, scope.userId),
          inArray(extractedFields.key, ["name", "insured_persons"]),
          ne(extractedFields.status, "rejected"),
        ),
      )
      .limit(1000),
  ]);
  const holderOf = new Map(holders.map((h) => [h.documentId, h.name]));
  const found = new Map<string, Candidate>();
  const add = (row: Omit<Candidate, "holder">, key: string) => {
    if (!found.has(key)) found.set(key, { ...row, holder: holderOf.get(row.documentId) ?? null });
  };
  for (const { sealed, ...row } of stored) {
    const value = vault.open(sealed, { userId: scope.userId, documentId: row.documentId });
    if (value)
      add({ ...row, masked: maskToLast4(value), complete: true }, `${row.documentId}:${value}`);
  }
  const complete = new Set([...found.values()].map((c) => c.documentId));
  for (const { value, ...row } of facts) {
    if (!complete.has(row.documentId))
      add({ ...row, masked: value, complete: false }, row.documentId);
  }
  for (const { text, ...row } of pages) {
    const hidden = HIDDEN[kind]!.exec(text)?.[0];
    // Twelve hidden digits are only an Aadhaar number if the page says so.
    const fits = kind !== "aadhaar" || ID_KINDS.aadhaar.words.test(text);
    if (hidden && fits && !complete.has(row.documentId)) {
      add({ ...row, masked: maskToLast4(hidden), complete: false }, row.documentId);
    }
  }
  return [...found.values()];
}

export interface NumberAnswer {
  status: "answered";
  answer: string;
  confirmed: boolean;
  citations: { documentId: string; page: number | null; snippet: string }[];
}

/**
 * Answers "What is Papa's PAN number?" from the stored numbers, without any AI service. That is
 * fast, exact, and keeps the number on this server. Null means the question is about something else.
 */
export async function answerWithNumber(
  db: Db,
  vault: Vault,
  input: {
    userId: string;
    userName: string;
    documentId: string | null;
    question: string;
    previous: string;
  },
): Promise<NumberAnswer | null> {
  const wanted = wantedNumber(input.question, input.previous);
  if (!wanted) return null;
  const all = await findCandidates(db, vault, input, wanted.kind);
  if (all.length === 0) return null;
  // The card itself is a better source than, for example, a policy that mentions the number.
  const cards = all.filter((c) => c.docType === TYPE_OF[wanted.kind]);

  const words = (c: Candidate) =>
    new Set(keywords([c.folder, c.title, c.holder].filter(Boolean).join(" ")));
  const hits = (c: Candidate) => wanted.who.filter((word) => words(c).has(word)).length;
  const best = Math.max(...all.map(hits));
  let chosen = cards.length > 0 ? cards : all;
  let unknownPerson = false;
  if (wanted.who.length > 0) {
    if (best > 0) {
      const named = all.filter((c) => hits(c) === best);
      const namedCards = named.filter((c) => cards.includes(c));
      chosen = namedCards.length > 0 ? namedCards : named;
    } else unknownPerson = true;
  } else if (/\b(my|mine|me)\b|मेरा|मेरी|ମୋ/i.test(input.question)) {
    const own = new Set(["me", "myself", "self", "mine", "my"]);
    const myName = keywords(input.userName);
    const mine = chosen.filter(
      (c) =>
        own.has(c.folder?.trim().toLowerCase() ?? "") ||
        (myName.length > 0 && myName.every((word) => words(c).has(word))),
    );
    if (mine.length > 0) chosen = mine;
  }
  chosen = chosen.slice(0, 8);
  return {
    status: "answered",
    answer: phrase(wanted.kind, chosen, unknownPerson, input.question),
    confirmed: true,
    citations: chosen.map((c) => ({
      documentId: c.documentId,
      page: c.page,
      snippet: `${ID_KINDS[wanted.kind].label} number: ${c.masked}`,
    })),
  };
}

function phrase(kind: IdKind, list: Candidate[], unknownPerson: boolean, question: string) {
  const language = detectLanguage(question);
  const label = ID_KINDS[kind].label;
  const whose = (c: Candidate) => maskGovernmentIds(c.holder ?? c.folder ?? c.title);
  const old = list.some((c) => !c.complete);
  const lines =
    list.length === 1
      ? `**${list[0]!.masked}**`
      : list.map((c) => `- ${whose(c)}: **${c.masked}**`).join("\n");
  const one = list.length === 1;
  if (language === "hi") {
    return [
      unknownPerson && "इस नाम का दस्तावेज़ नहीं मिला। मेरे पास यह है:",
      `${label} नंबर${one ? ` (${whose(list[0]!)})` : ""}:${one ? " " : "\n"}${lines}`,
      old
        ? "कुछ नंबर पूरे सहेजे नहीं गए थे। दस्तावेज़ खोलकर “Read again” चुनें, फिर पूछें।"
        : "कृपया नीचे दिए दस्तावेज़ से मिलाकर जाँच लें।",
    ]
      .filter(Boolean)
      .join("\n\n");
  }
  if (language === "or") {
    return [
      unknownPerson && "ଏହି ନାମର ଦଲିଲ ମିଳିଲା ନାହିଁ। ମୋ ପାଖରେ ଏହା ଅଛି:",
      `${label} ନମ୍ବର${one ? ` (${whose(list[0]!)})` : ""}:${one ? " " : "\n"}${lines}`,
      old
        ? "କିଛି ନମ୍ବର ପୂରା ସଞ୍ଚୟ ହୋଇନଥିଲା। ଦଲିଲ ଖୋଲି “Read again” ବାଛନ୍ତୁ, ତା’ପରେ ପଚାରନ୍ତୁ।"
        : "ଦୟାକରି ତଳେ ଥିବା ଦଲିଲ ସହିତ ମିଳାଇ ଦେଖନ୍ତୁ।",
    ]
      .filter(Boolean)
      .join("\n\n");
  }
  return [
    unknownPerson && "I found no document for that name, but I have this:",
    one
      ? `The ${label} number of ${whose(list[0]!)} is ${lines}.`
      : `I found more than one ${label} number:\n${lines}`,
    old
      ? "Only the last 4 characters were kept when some of these documents were added. Open the document, choose “Read again” in its options, and ask me again."
      : `Please check it against the document${one ? "" : "s"} below before you use it.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** The full numbers in these documents of this user, to show in place of the hidden ones. */
export async function numbersIn(db: Db, vault: Vault, userId: string, documentIds: string[]) {
  const byDocument = new Map<string, string[]>();
  if (documentIds.length === 0) return byDocument;
  const rows = await db
    .select()
    .from(idNumbers)
    .where(and(eq(idNumbers.userId, userId), inArray(idNumbers.documentId, documentIds)));
  for (const row of rows) {
    const value = vault.open(row.sealed, row);
    if (value) byDocument.set(row.documentId, [...(byDocument.get(row.documentId) ?? []), value]);
  }
  return byDocument;
}
