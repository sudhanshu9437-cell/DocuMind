import { z } from "zod";
import { reminderSchema } from "./reminders.ts";

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_PAGES = 50;
export const MIME_EXTENSIONS = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
} as const;
export type FileMime = keyof typeof MIME_EXTENSIONS;

/** Decides the type from the file's first bytes. The name and the browser can be wrong. */
export function detectFileType(bytes: Uint8Array): FileMime | "heic" | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (ascii(0, 5) === "%PDF-") return "application/pdf";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && ascii(1, 8) === "PNG\r\n\x1a\n") return "image/png";
  if (ascii(4, 8) === "ftyp" && /^(hei|hev|mif1|msf1)/.test(ascii(8, 12))) return "heic";
  return null;
}

export type ValueType = "date" | "amount" | "text" | "id_masked";
export interface FieldDefinition {
  label: string;
  type: ValueType;
  /** Set on dates people need to act on. This is the reminder's title. */
  reminder?: string;
}
type Fields = Record<string, FieldDefinition>;

const text = (label: string): FieldDefinition => ({ label, type: "text" });
const amount = (label: string): FieldDefinition => ({ label, type: "amount" });
const id = (label: string): FieldDefinition => ({ label, type: "id_masked" });
const date = (label: string, reminder?: string): FieldDefinition => ({
  label,
  type: "date",
  ...(reminder && { reminder }),
});

/** The facts we look for in each document type (brief section 6). */
export const DOCUMENT_TYPES = {
  electricity_bill: {
    label: "Electricity bill",
    fields: {
      provider: text("Provider"),
      consumer_number: id("Consumer number"),
      bill_date: date("Bill date"),
      billing_period: text("Billing period"),
      units_consumed: text("Units used"),
      amount_due: amount("Amount due"),
      due_date: date("Due date", "Pay the electricity bill"),
    } as Fields,
  },
  health_insurance: {
    label: "Health insurance",
    fields: {
      insurer: text("Insurer"),
      policy_number: id("Policy number"),
      insured_persons: text("Insured people"),
      sum_insured: amount("Sum insured"),
      premium: amount("Premium"),
      start_date: date("Start date"),
      expiry_date: date("Expiry date", "Renew health insurance"),
    } as Fields,
  },
  life_insurance: {
    label: "Life insurance",
    fields: {
      insurer: text("Insurer"),
      policy_number: id("Policy number"),
      premium_amount: amount("Premium"),
      premium_frequency: text("Premium is paid"),
      next_premium_due_date: date("Next premium due", "Pay the life insurance premium"),
      maturity_date: date("Maturity date", "Life insurance matures"),
    } as Fields,
  },
  vehicle_document: {
    label: "Vehicle insurance or PUC",
    fields: {
      vehicle_number: text("Vehicle number"),
      document_kind: text("Kind"),
      issuer: text("Issued by"),
      valid_from: date("Valid from"),
      valid_until: date("Valid until", "Renew the vehicle document"),
    } as Fields,
  },
  warranty: {
    label: "Warranty",
    fields: {
      product: text("Product"),
      brand: text("Brand"),
      purchase_date: date("Purchase date"),
      warranty_end_date: date("Warranty ends", "Warranty ends"),
      seller: text("Seller"),
      invoice_number: text("Invoice number"),
    } as Fields,
  },
  aadhaar_card: {
    label: "Aadhaar card",
    fields: {
      name: text("Name"),
      date_of_birth: date("Date of birth"),
      gender: text("Gender"),
      address: text("Address"),
      aadhaar_number: id("Aadhaar number"),
    } as Fields,
  },
  pan_card: {
    label: "PAN card",
    fields: {
      name: text("Name"),
      fathers_name: text("Father’s name"),
      date_of_birth: date("Date of birth"),
      pan_number: id("PAN number"),
    } as Fields,
  },
  identity_document: {
    label: "Passport, licence or voter ID",
    fields: {
      document_kind: text("Kind"),
      name: text("Name"),
      date_of_birth: date("Date of birth"),
      id_number: id("ID number"),
      issue_date: date("Issue date"),
      expiry_date: date("Expiry date", "Renew the ID"),
    } as Fields,
  },
  marksheet: {
    label: "Marksheet or result",
    fields: {
      name: text("Student"),
      exam: text("Exam"),
      board: text("Board or university"),
      roll_number: text("Roll number"),
      exam_year: text("Year"),
      total_marks: text("Total marks"),
      percentage: text("Percentage or CGPA"),
      result: text("Result"),
    } as Fields,
  },
  other: { label: "Other document", fields: {} as Fields },
} as const;

export type DocumentType = keyof typeof DOCUMENT_TYPES;
export const DOCUMENT_TYPE_KEYS = Object.keys(DOCUMENT_TYPES) as [DocumentType, ...DocumentType[]];
export const documentTypeSchema = z.enum(DOCUMENT_TYPE_KEYS);

/** Date pairs that must be in this order. A wrong order means something was misread. */
export const DATE_ORDER: [string, string][] = [
  ["bill_date", "due_date"],
  ["start_date", "expiry_date"],
  ["issue_date", "expiry_date"],
  ["date_of_birth", "issue_date"],
  ["valid_from", "valid_until"],
  ["purchase_date", "warranty_end_date"],
  ["next_premium_due_date", "maturity_date"],
];

/** The reminder title for a date, or null if nobody needs to act on it. */
export function reminderTitle(docType: string | null, key: string, label: string): string | null {
  const known = DOCUMENT_TYPES[docType as DocumentType]?.fields[key];
  if (known) return known.reminder ?? null;
  return /\b(due|expir\w*|valid (until|till|upto|up to)|renew\w*|last date|deadline|matur\w*|ends?)\b/i.test(
    label,
  )
    ? label
    : null;
}

/** Why a document could not be read, in words for the user. */
export const DOCUMENT_ERRORS = {
  password_protected:
    "This PDF is locked with a password. Save a copy without the password and add that instead.",
  unreadable_file: "We could not open this file. It may be damaged. Try adding it again.",
  too_many_pages: `This document has more than ${MAX_PAGES} pages. Split it and add the part you need.`,
  no_text: "We could not find any readable text. Try a clearer, well-lit photo.",
  ai_unavailable: "The reading service is busy right now. Please try again in a few minutes.",
  processing_failed: "Something went wrong while reading this document. Please try again.",
} as const;
export type DocumentErrorCode = keyof typeof DOCUMENT_ERRORS;

export const documentStatusSchema = z.enum([
  "pending_upload",
  "uploaded",
  "processing",
  "ready",
  "failed",
]);
export type DocumentStatus = z.infer<typeof documentStatusSchema>;

export const documentSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  folderId: z.uuid().nullable(),
  docType: documentTypeSchema.nullable(),
  mimeType: z.string(),
  sizeBytes: z.number(),
  pageCount: z.number().nullable(),
  status: documentStatusSchema,
  stage: z.string().nullable(),
  error: z.string().nullable(),
  summary: z.string().nullable(),
  thumbnailUrl: z.string().nullable(),
  toReview: z.number(),
  starred: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type Document = z.infer<typeof documentSchema>;
export const documentListSchema = z.object({
  documents: z.array(documentSchema),
  nextCursor: z.string().nullable(),
});

const box = z.tuple([z.number(), z.number(), z.number(), z.number()]);
export const fieldSchema = z.object({
  id: z.uuid(),
  key: z.string(),
  label: z.string(),
  /** ISO date, plain number, text, or masked number, depending on the type. */
  value: z.string(),
  valueType: z.enum(["date", "amount", "text", "id_masked"]),
  pageNumber: z.number().nullable(),
  snippet: z.string().nullable(),
  /** Where the snippet is on the page: x, y, width, height as fractions of the page. */
  boxes: z.array(box),
  confidence: z.number(),
  status: z.enum(["suggested", "confirmed", "rejected"]),
  editedByUser: z.boolean(),
});
export type Field = z.infer<typeof fieldSchema>;

export const documentDetailSchema = documentSchema.extend({
  fields: z.array(fieldSchema),
  reminders: z.array(reminderSchema),
});
export type DocumentDetail = z.infer<typeof documentDetailSchema>;

export const pageSchema = z.object({
  pageNumber: z.number(),
  text: z.string(),
  ocrUsed: z.boolean(),
  imageUrl: z.string(),
});
export type Page = z.infer<typeof pageSchema>;

// --- Sharing ---

/** Accepts "ravi", "@ravi" and "ravi@example.com". */
export const shareDocumentSchema = z.strictObject({
  to: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .transform((value, ctx): { username: string } | { email: string } => {
      const name = value.replace(/^@/, "");
      if (/^[a-z][a-z0-9_]{2,19}$/.test(name)) return { username: name };
      if (z.email().safeParse(value).success) return { email: value };
      ctx.addIssue({ code: "custom", message: "Enter a username or an email address." });
      return z.NEVER;
    }),
});
/** Only what the owner typed: a username never reveals its email address, or the reverse. */
const recipientSchema = z.object({ username: z.string().nullable(), email: z.string().nullable() });
export type Recipient = z.infer<typeof recipientSchema>;
/** What the owner sees: one person who can open the document. */
export const shareSchema = z.object({
  id: z.uuid(),
  to: recipientSchema,
  createdAt: z.iso.datetime(),
});
export type Share = z.infer<typeof shareSchema>;
export const shareListSchema = z.object({ shares: z.array(shareSchema) });

/** What the other person sees. The id is the id of the share, not of the document. */
export const sharedDocumentSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  docType: documentTypeSchema.nullable(),
  pageCount: z.number().nullable(),
  thumbnailUrl: z.string().nullable(),
  sharedBy: z.object({ name: z.string(), username: z.string() }),
  /** Their own copy, if they saved one. */
  savedDocumentId: z.uuid().nullable(),
  /** False until they open it for the first time. */
  seen: z.boolean(),
  sharedAt: z.iso.datetime(),
});
export type SharedDocument = z.infer<typeof sharedDocumentSchema>;
export const sharedListSchema = z.object({ documents: z.array(sharedDocumentSchema) });
/** One document the user shared with one person. */
export const sentShareSchema = shareSchema.extend({
  documentId: z.uuid(),
  title: z.string(),
  thumbnailUrl: z.string().nullable(),
});
export type SentShare = z.infer<typeof sentShareSchema>;
export const sentListSchema = z.object({ shares: z.array(sentShareSchema) });
export const sharedDetailSchema = sharedDocumentSchema.extend({
  summary: z.string().nullable(),
  fields: z.array(fieldSchema),
});
export type SharedDocumentDetail = z.infer<typeof sharedDetailSchema>;

const docTitle = z.string().trim().min(1, "Enter a title.").max(120);
export const createDocumentSchema = z.strictObject({
  filename: z.string().trim().min(1).max(255),
  mimeType: z.enum(Object.keys(MIME_EXTENSIONS) as [FileMime, ...FileMime[]], {
    error: "Add a PDF, JPG or PNG file.",
  }),
  sizeBytes: z
    .number()
    .int()
    .min(1, "This file is empty.")
    .max(MAX_FILE_BYTES, "Files can be up to 20 MB."),
  folderId: z.uuid().nullable().default(null),
  /** Without these, the name and type are found by reading the document. */
  title: docTitle.optional(),
  docType: documentTypeSchema.optional(),
});
export type CreateDocument = z.input<typeof createDocumentSchema>;
export const uploadTicketSchema = z.object({ id: z.uuid(), uploadUrl: z.string() });

export const updateDocumentSchema = z
  .strictObject({
    title: docTitle,
    folderId: z.uuid().nullable(),
    starred: z.boolean(),
    /** Choosing another type reads the document again. */
    docType: documentTypeSchema,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update.");
export type UpdateDocument = z.infer<typeof updateDocumentSchema>;

export const updateFieldSchema = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("confirm"),
    value: z.string().trim().min(1, "Enter a value.").max(300).optional(),
  }),
  z.strictObject({ action: z.literal("reject") }),
]);
export type UpdateField = z.infer<typeof updateFieldSchema>;

/** Turns what a person or model wrote into the stored form, or null if it is not valid. */
export function normalizeAmount(value: string): string | null {
  const cleaned = value.replace(/(?:rs\.?|inr|₹|\/-|,|\s)/gi, "");
  if (!/^\d{1,13}(\.\d{1,2})?$/.test(cleaned)) return null;
  return String(Number(cleaned));
}

export function formatAmount(value: string): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: value.includes(".") ? 2 : 0,
  }).format(Number(value));
}

// --- Questions ---

export const citationSchema = z.object({
  documentId: z.uuid(),
  documentTitle: z.string(),
  page: z.number().nullable(),
  snippet: z.string(),
  /** For showing the document next to the answer. */
  docType: documentTypeSchema.nullable(),
  folderName: z.string().nullable(),
  thumbnailUrl: z.string().nullable(),
  pageCount: z.number().nullable(),
});
export type Citation = z.infer<typeof citationSchema>;
export const messageSchema = z.object({
  id: z.uuid(),
  role: z.enum(["user", "assistant"]),
  content: z.string(),
  status: z.enum(["answered", "not_found", "removed"]).nullable(),
  /** False when the answer uses a fact the user has not checked yet. */
  confirmed: z.boolean(),
  citations: z.array(citationSchema),
  createdAt: z.iso.datetime(),
});
export type Message = z.infer<typeof messageSchema>;
export const messageListSchema = z.object({ messages: z.array(messageSchema) });
/** What the server reports while it works on an answer, one JSON object per line. */
export const askEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("searching") }),
  z.object({ type: z.literal("reading"), documents: z.array(z.string()) }),
  z.object({ type: z.literal("done"), messages: z.array(messageSchema) }),
  z.object({ type: z.literal("error"), message: z.string() }),
]);
export type AskEvent = z.infer<typeof askEventSchema>;
export const threadSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  /** The one document this chat is about. Null means all documents. */
  documentId: z.uuid().nullable(),
  documentTitle: z.string().nullable(),
  pinned: z.boolean(),
  /** The last answer, or the message that matches a search. ID numbers are hidden in it. */
  preview: z.string().nullable(),
  /** When the last message was written. */
  updatedAt: z.iso.datetime(),
});
export type Thread = z.infer<typeof threadSchema>;
export const threadListSchema = z.object({ threads: z.array(threadSchema) });
export const createThreadSchema = z.strictObject({ documentId: z.uuid().nullable().default(null) });
export const updateThreadSchema = z
  .strictObject({
    title: z.string().trim().min(1, "Enter a name.").max(80, "Use 80 characters or fewer."),
    pinned: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update.");
export type UpdateThread = z.infer<typeof updateThreadSchema>;
export const askSchema = z.strictObject({
  question: z.string().trim().min(2, "Type a question.").max(500, "Use 500 characters or fewer."),
  /** An earlier question of this chat. It and everything after it is replaced. */
  replaces: z.uuid().optional(),
});
