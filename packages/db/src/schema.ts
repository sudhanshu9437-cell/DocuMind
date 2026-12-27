import { newUsername, type Explanation, type IdKind, type Language } from "@documind/shared";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";

const id = () => uuid().primaryKey().defaultRandom();
const time = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => time("created_at").notNull().defaultNow();
const updatedAt = () => time("updated_at").notNull().defaultNow();
const userId = () =>
  uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" });

// --- Tables managed by Better Auth. Property names must match its field names. ---

export const users = pgTable("users", {
  id: id(),
  name: text().notNull(),
  /** Always lower case. Others use it to share a document without knowing the email address. */
  username: text()
    .notNull()
    .unique()
    .$defaultFn(() => newUsername()),
  email: text().notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text(),
  language: text().notNull().default("en"),
  /** IANA name. Reminders are sent at 09:00 in this time zone. */
  timezone: text().notNull().default("Asia/Kolkata"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    userId: userId(),
    token: text().notNull().unique(),
    expiresAt: time("expires_at").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.userId)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: id(),
    userId: userId(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: time("access_token_expires_at"),
    refreshTokenExpiresAt: time("refresh_token_expires_at"),
    scope: text(),
    password: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.userId)],
);

export const verifications = pgTable(
  "verifications",
  {
    id: id(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: time("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.identifier)],
);

export const rateLimits = pgTable("rate_limits", {
  id: id(),
  key: text().notNull().unique(),
  count: integer().notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

// --- DocuMind tables ---

export const folders = pgTable(
  "folders",
  {
    id: id(),
    userId: userId(),
    name: text().notNull(),
    kind: text({ enum: ["person", "asset", "general"] }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    // Also serves lookups by user_id alone.
    uniqueIndex("folders_user_id_name_unique").on(t.userId, sql`lower(${t.name})`),
    // Lets documents (step 2) prove in the database that a folder has the same owner.
    unique("folders_id_user_id_unique").on(t.id, t.userId),
  ],
);

/** What happened and when. Never store document content or personal details here. */
export const auditEvents = pgTable(
  "audit_events",
  {
    id: id(),
    userId: userId(),
    event: text({
      enum: ["login", "document_deleted", "document_shared", "exported"],
    }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId)],
);

/** Size of the search vectors. Changing it needs a migration and re-reading all documents. */
export const EMBEDDING_DIMENSIONS = 768;

const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

export const documents = pgTable(
  "documents",
  {
    id: id(),
    userId: userId(),
    folderId: uuid("folder_id"),
    title: text().notNull(),
    /** True once the user renamed it, so reading it again keeps their title. */
    titleEdited: boolean("title_edited").notNull().default(false),
    docType: text("doc_type"),
    docTypeConfidence: real("doc_type_confidence"),
    /** True once the user chose the type, so it is not detected again. */
    docTypeLocked: boolean("doc_type_locked").notNull().default(false),
    storageKey: text("storage_key").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    pageCount: integer("page_count"),
    status: text({
      enum: ["pending_upload", "uploaded", "processing", "ready", "failed"],
    }).notNull(),
    errorCode: text("error_code"),
    summary: text(),
    starred: boolean().notNull().default(false),
    /** Identifies the latest request to read this document. Older jobs are ignored. */
    runId: uuid("run_id").notNull().defaultRandom(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("documents_id_user_id_unique").on(t.id, t.userId),
    index().on(t.userId, t.createdAt),
    index().on(t.status, t.updatedAt),
    // The folder must belong to the same user. The API unfiles documents before deleting one.
    foreignKey({ columns: [t.folderId, t.userId], foreignColumns: [folders.id, folders.userId] }),
  ],
);

/** Links a row to a document of the same user, and removes it with the document. */
const ownedDocument = (t: { documentId: AnyPgColumn; userId: AnyPgColumn }) =>
  foreignKey({
    columns: [t.documentId, t.userId],
    foreignColumns: [documents.id, documents.userId],
  }).onDelete("cascade");

export const documentPages = pgTable(
  "document_pages",
  {
    documentId: uuid("document_id").notNull(),
    userId: userId(),
    pageNumber: integer("page_number").notNull(),
    text: text().notNull(),
    ocrUsed: boolean("ocr_used").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.documentId, t.pageNumber] }),
    index().on(t.userId),
    ownedDocument(t),
  ],
);

export const extractedFields = pgTable(
  "extracted_fields",
  {
    id: id(),
    documentId: uuid("document_id").notNull(),
    userId: userId(),
    key: text().notNull(),
    label: text().notNull(),
    /** What the document says. Masked for ID numbers. */
    rawValue: text("raw_value").notNull(),
    normalizedValue: text("normalized_value").notNull(),
    valueType: text("value_type", { enum: ["date", "amount", "text", "id_masked"] }).notNull(),
    pageNumber: integer("page_number"),
    snippet: text(),
    boxes: jsonb().$type<[number, number, number, number][]>().notNull().default([]),
    confidence: real().notNull(),
    status: text({ enum: ["suggested", "confirmed", "rejected"] })
      .notNull()
      .default("suggested"),
    editedByUser: boolean("edited_by_user").notNull().default(false),
    position: integer().notNull().default(0),
    confirmedAt: time("confirmed_at"),
  },
  (t) => [
    unique("extracted_fields_document_id_key_unique").on(t.documentId, t.key),
    index().on(t.userId),
    ownedDocument(t),
  ],
);

/**
 * Full ID numbers, so that the owner can ask for them. They are encrypted (see vault.ts) and never
 * part of page text, search or anything sent to an AI service, where only the last 4 are kept.
 */
export const idNumbers = pgTable(
  "id_numbers",
  {
    id: id(),
    documentId: uuid("document_id").notNull(),
    userId: userId(),
    /** The key of the fact that shows this number, if there is one. */
    key: text().notNull(),
    kind: text().$type<IdKind | "other">().notNull(),
    sealed: text().notNull(),
    pageNumber: integer("page_number"),
  },
  (t) => [
    unique("id_numbers_document_id_key_unique").on(t.documentId, t.key),
    index().on(t.userId, t.kind),
    ownedDocument(t),
  ],
);

export const reminders = pgTable(
  "reminders",
  {
    id: id(),
    userId: userId(),
    documentId: uuid("document_id"),
    fieldId: uuid("field_id").references(() => extractedFields.id, { onDelete: "cascade" }),
    title: text().notNull(),
    dueOn: date("due_on", { mode: "string" }).notNull(),
    /** When the next email goes out. Null means nothing more to send. */
    remindAt: time("remind_at"),
    recurrence: text({ enum: ["none", "monthly", "quarterly", "half_yearly", "yearly"] })
      .notNull()
      .default("none"),
    status: text({ enum: ["suggested", "scheduled", "sent", "snoozed", "done"] }).notNull(),
    /** One reminder per fact, however often it is confirmed or read again. */
    idempotencyKey: text("idempotency_key").notNull().unique(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId, t.dueOn), index().on(t.remindAt), ownedDocument(t)],
);

/** One row per reminder and day. The primary key makes a second send impossible. */
export const reminderDeliveries = pgTable(
  "reminder_deliveries",
  {
    reminderId: uuid("reminder_id")
      .notNull()
      .references(() => reminders.id, { onDelete: "cascade" }),
    dueOn: date("due_on", { mode: "string" }).notNull(),
    day: date({ mode: "string" }).notNull(),
    claimedAt: time("claimed_at").notNull().defaultNow(),
    sentAt: time("sent_at"),
  },
  (t) => [primaryKey({ columns: [t.reminderId, t.dueOn, t.day] })],
);

export const chunks = pgTable(
  "chunks",
  {
    id: id(),
    userId: userId(),
    documentId: uuid("document_id").notNull(),
    pageNumber: integer("page_number").notNull(),
    chunkIndex: integer("chunk_index").notNull(),
    content: text().notNull(),
    /** Vectors from different models cannot be compared, so searches filter on this. */
    embeddingModel: text("embedding_model").notNull(),
    embedding: vector({ dimensions: EMBEDDING_DIMENSIONS }).notNull(),
    tsv: tsvector().generatedAlwaysAs(sql`to_tsvector('simple', content)`),
  },
  (t) => [
    unique("chunks_document_id_chunk_index_unique").on(t.documentId, t.chunkIndex),
    index().on(t.userId),
    index("chunks_embedding_index").using("hnsw", t.embedding.op("vector_cosine_ops")),
    index("chunks_tsv_index").using("gin", t.tsv),
    ownedDocument(t),
  ],
);

/** One saved explanation per document and language. */
export const documentExplanations = pgTable(
  "document_explanations",
  {
    documentId: uuid("document_id").notNull(),
    userId: userId(),
    language: text().$type<Language>().notNull(),
    /** Fingerprint of the facts and text it was written from. If it differs, it is out of date. */
    basis: text().notNull(),
    content: jsonb().$type<Explanation>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.documentId, t.language] }),
    index().on(t.userId),
    ownedDocument(t),
  ],
);

/**
 * Lets one other person see a document. user_id is the owner. The other person is either an account,
 * found by its username, or an email address, which may not have an account yet.
 */
export const documentShares = pgTable(
  "document_shares",
  {
    id: id(),
    documentId: uuid("document_id").notNull(),
    userId: userId(),
    /** Always lower case. */
    recipientEmail: text("recipient_email"),
    recipientId: uuid("recipient_id").references(() => users.id, { onDelete: "cascade" }),
    /** When the other person first opened it. Until then it counts as new. */
    seenAt: time("seen_at"),
    /** The copy the other person saved in their own documents. */
    savedDocumentId: uuid("saved_document_id").references(() => documents.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
  },
  (t) => [
    unique("document_shares_document_id_recipient_email_unique").on(t.documentId, t.recipientEmail),
    index().on(t.userId),
    unique("document_shares_document_id_recipient_id_unique").on(t.documentId, t.recipientId),
    check(
      "document_shares_one_recipient",
      sql`num_nonnulls(${t.recipientEmail}, ${t.recipientId}) = 1`,
    ),
    index().on(t.recipientId, t.createdAt),
    index().on(t.recipientEmail, t.createdAt),
    index().on(t.savedDocumentId),
    ownedDocument(t),
  ],
);

/**
 * user_id has friend_id in their list. Each person decides about their own list, so this says
 * nothing about the other direction.
 */
export const friendships = pgTable(
  "friendships",
  {
    userId: userId(),
    friendId: uuid("friend_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** True while the friend still has to choose: add this person back, or skip. */
    noticeOpen: boolean("notice_open").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.friendId] }),
    index().on(t.friendId),
    check("friendships_not_self", sql`${t.userId} <> ${t.friendId}`),
  ],
);

export interface StoredCitation {
  documentId: string;
  page: number | null;
  snippet: string;
}

export const chatThreads = pgTable(
  "chat_threads",
  {
    id: id(),
    userId: userId(),
    /** Null means all documents. */
    documentId: uuid("document_id"),
    title: text().notNull(),
    pinned: boolean().notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    unique("chat_threads_id_user_id_unique").on(t.id, t.userId),
    index().on(t.userId, t.createdAt),
    ownedDocument(t),
  ],
);

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: id(),
    threadId: uuid("thread_id").notNull(),
    userId: userId(),
    role: text({ enum: ["user", "assistant"] }).notNull(),
    content: text().notNull(),
    status: text({ enum: ["answered", "not_found", "removed"] }),
    confirmed: boolean().notNull().default(true),
    citations: jsonb().$type<StoredCitation[]>().notNull().default([]),
    createdAt: createdAt(),
  },
  (t) => [
    index().on(t.userId),
    index().on(t.threadId, t.createdAt),
    foreignKey({
      columns: [t.threadId, t.userId],
      foreignColumns: [chatThreads.id, chatThreads.userId],
    }).onDelete("cascade"),
  ],
);

/** Progress of reading a document, for the status screen and for finding problems. */
export const processingJobs = pgTable(
  "processing_jobs",
  {
    documentId: uuid("document_id").primaryKey(),
    userId: userId(),
    stage: text().notNull(),
    attempts: integer().notNull().default(0),
    lastErrorCode: text("last_error_code"),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.userId), ownedDocument(t)],
);

/**
 * Files waiting to be deleted. Written in the same transaction that deletes the document or
 * account, so files are never forgotten. No user_id, because it must outlive the account.
 */
export const fileDeletions = pgTable("file_deletions", {
  id: id(),
  prefix: text().notNull(),
  createdAt: createdAt(),
});
