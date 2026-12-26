import type { DocumentErrorCode, DocumentType, Language, ValueType } from "@documind/shared";

/** A problem that trying again will not fix. The code maps to a message for the user. */
export class DocumentError extends Error {
  readonly code: DocumentErrorCode;
  constructor(code: DocumentErrorCode) {
    super(code);
    this.code = code;
  }
}

/** The AI service failed or is over its limit. Trying again later may work. */
export class AiUnavailableError extends Error {}

export interface PageText {
  number: number;
  text: string;
}

/** A fact as the model reports it. Nothing here is trusted until validate.ts has checked it. */
export interface RawField {
  key: string;
  label?: string;
  type?: ValueType;
  value: string;
  page: number;
  snippet: string;
  confidence: number;
}
export interface Extraction {
  title: string;
  summary: string;
  fields: RawField[];
}

/**
 * Something an answer may be based on. Facts are checked values, passages are page text, and a
 * document says that a paper exists and what it is.
 */
export interface Source {
  id: string;
  kind: "fact" | "passage" | "document";
  documentId: string;
  documentTitle: string;
  page: number | null;
  text: string;
  /** Shown to the user as evidence. Defaults to the quote. */
  snippet?: string;
  confirmed: boolean;
}
export interface RawAnswer {
  found: boolean;
  answer: string;
  citations: { sourceId: string; quote: string }[];
}
export interface Question {
  question: string;
  sources: Source[];
  /** Earlier turns, so follow-up questions make sense. */
  history: { role: "user" | "assistant"; content: string }[];
  today: string;
}

export interface RawExplanation {
  overview: string;
  points: { heading: string; text: string; sourceId: string; quote: string }[];
}

export interface AiProvider {
  /** Stored with every vector. Vectors of different models cannot be compared. */
  embeddingModel: string;
  readImage(jpeg: Uint8Array): Promise<string>;
  classify(pages: PageText[]): Promise<{ docType: DocumentType; confidence: number }>;
  extract(docType: DocumentType, pages: PageText[]): Promise<Extraction>;
  answer(question: Question): Promise<RawAnswer>;
  explain(input: { language: Language; sources: Source[] }): Promise<RawExplanation>;
  embed(texts: string[], purpose: "document" | "query"): Promise<number[][]>;
  /** Tokens used so far, to estimate cost. Always 0 without an AI service. */
  usage(): { input: number; output: number };
  close(): Promise<void>;
}
export const EMBEDDING_DIMENSIONS = 768;
