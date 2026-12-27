import { z } from "zod";
import { languageSchema } from "./languages.ts";

export * from "./dates.ts";
export * from "./documents.ts";
export * from "./id-numbers.ts";
export * from "./languages.ts";
export * from "./mask.ts";
export * from "./reminders.ts";

/** Result of the API's readiness check. */
export const healthSchema = z.object({
  status: z.enum(["ok", "degraded"]),
  checks: z.object({ database: z.boolean(), redis: z.boolean(), storage: z.boolean() }),
});
export type Health = z.infer<typeof healthSchema>;

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

/** Public settings the login page needs before anyone is logged in. */
export const publicConfigSchema = z.object({
  testInboxUrl: z.url().nullable(),
  /** False means simple built-in rules read the documents, because no AI key is set. */
  aiEnabled: z.boolean(),
  /** False hides "Continue with Google", because no Google client is set up. */
  googleEnabled: z.boolean(),
});
export type PublicConfig = z.infer<typeof publicConfigSchema>;

/** Every API error uses this shape. */
export const apiErrorSchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

/** Queue names shared by the API (producer) and worker (consumer). */
export const QUEUES = { documents: "documents", maintenance: "maintenance" } as const;
export interface DocumentJob {
  documentId: string;
  /** Changes on every new request to read the document, so old jobs cannot overwrite it. */
  runId: string;
}

/** True for real IANA time zones such as "Asia/Kolkata". Offsets like "+05:30" are refused. */
export function isTimeZone(value: string): boolean {
  if (!/^[A-Za-z]/.test(value)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}
export const DEFAULT_TIME_ZONE = "Asia/Kolkata";

/** Names that could be mistaken for the app itself. */
const RESERVED = ["admin", "administrator", "documind", "support", "help", "security", "official"];
export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .transform((value) => value.replace(/^@/, ""))
  .pipe(
    z
      .string()
      .regex(
        /^[a-z][a-z0-9_]{2,19}$/,
        "A username has 3 to 20 letters, numbers or _ and starts with a letter.",
      )
      .refine((value) => !RESERVED.includes(value), "This username is not available."),
  );
/** A first username, which the user can change. Never made from the email address. */
export function newUsername(name = ""): string {
  const first = name.trim().split(/\s+/)[0]!.toLowerCase();
  const letters = first.replace(/[^a-z0-9]/g, "").replace(/^[0-9]+/, "");
  return `${letters.slice(0, 14) || "user"}${Math.floor(100_000 + Math.random() * 900_000)}`;
}

export const meSchema = z.object({
  id: z.uuid(),
  username: z.string(),
  email: z.string(),
  name: z.string(),
  language: languageSchema,
  timezone: z.string(),
});
export type Me = z.infer<typeof meSchema>;

/** What the profile page shows on top of `Me`. */
export const profileSchema = z.object({
  memberSince: z.iso.datetime(),
  documents: z.number().int(),
  folders: z.number().int(),
  reminders: z.number().int(),
  friends: z.number().int(),
  hasPassword: z.boolean(),
  hasGoogle: z.boolean(),
});
export type Profile = z.infer<typeof profileSchema>;

export const updateMeSchema = z
  .strictObject({
    name: z.string().trim().max(80),
    username: usernameSchema,
    language: languageSchema,
    timezone: z.string().refine(isTimeZone, "Choose a valid time zone."),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update.");
export type UpdateMe = z.infer<typeof updateMeSchema>;

/** What users see of each other. Never the email address. */
export const personSchema = z.object({ id: z.uuid(), name: z.string(), username: z.string() });
export type Person = z.infer<typeof personSchema>;
export const foundPersonSchema = personSchema.extend({ isFriend: z.boolean() });
export type FoundPerson = z.infer<typeof foundPersonSchema>;
export const friendListSchema = z.object({ friends: z.array(personSchema) });
export const peopleListSchema = z.object({ people: z.array(foundPersonSchema) });

export const MAX_FRIENDS = 500;
export const addFriendSchema = z.strictObject({ id: z.uuid() });
export const MIN_PEOPLE_SEARCH = 2;
/** People are found by name or by username, with or without its @. */
export const cleanPeopleSearch = (text: string) => text.trim().replace(/^@/, "").trim();
export const peopleSearchSchema = z
  .string()
  .max(100)
  .transform(cleanPeopleSearch)
  .pipe(z.string().min(MIN_PEOPLE_SEARCH, "Type at least 2 letters."));

/** What is waiting for the user. */
export const noticesSchema = z.object({
  /** Received documents that were never opened. */
  newDocuments: z.number().int(),
  /** People who added the user and wait for an answer: add them back, or skip. */
  addedBy: z.array(personSchema),
});
export type Notices = z.infer<typeof noticesSchema>;

export const MAX_FOLDERS = 100;
export const folderKindSchema = z.enum(["person", "asset", "general"]);
export type FolderKind = z.infer<typeof folderKindSchema>;

const folderName = z
  .string()
  .trim()
  .min(1, "Enter a folder name.")
  .max(60, "Use 60 characters or fewer.");
export const createFolderSchema = z.strictObject({ name: folderName, kind: folderKindSchema });
export type CreateFolder = z.infer<typeof createFolderSchema>;
export const updateFolderSchema = createFolderSchema
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update.");
export type UpdateFolder = z.infer<typeof updateFolderSchema>;

export const folderSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: folderKindSchema,
  createdAt: z.iso.datetime(),
  documentCount: z.number().int(),
  /** The first pages of the newest documents, at most three. */
  thumbnails: z.array(z.string()),
  /** The next date to remember, or one that has passed and is not done. */
  nextDue: z.object({ title: z.string(), dueOn: z.string() }).nullable(),
});
export type Folder = z.infer<typeof folderSchema>;
export const folderListSchema = z.object({
  folders: z.array(folderSchema),
  /** Documents that are in no folder. */
  unfiledCount: z.number().int(),
  starredCount: z.number().int(),
});
export type FolderList = z.infer<typeof folderListSchema>;

/** The runId is also the job id, so the same request cannot be queued twice. */
export const documentJobOptions = (job: DocumentJob) => ({
  jobId: job.runId,
  attempts: 3,
  backoff: { type: "exponential" as const, delay: 10_000 },
  removeOnComplete: true,
  removeOnFail: true,
});

/**
 * What may be logged about an error. Database errors repeat the values that were being saved,
 * which can be document text, so only the cause's own message is kept.
 */
export function safeError(error: unknown) {
  if (!(error instanceof Error)) return { name: "unknown" };
  const cause = error.cause as { message?: string; code?: string } | undefined;
  const isQuery = "query" in error && "params" in error;
  return {
    name: error.name,
    code: (error as { code?: string }).code ?? cause?.code,
    message: isQuery ? `Database query failed: ${cause?.message ?? "unknown"}` : error.message,
    stack: error.stack?.split("\n").filter((line) => line.startsWith("    at ")),
  };
}
