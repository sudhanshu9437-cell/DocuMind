import { webEnv } from "@documind/config/web";
import {
  apiErrorSchema,
  documentDetailSchema,
  savedExplanationSchema,
  documentListSchema,
  documentSchema,
  fieldSchema,
  folderListSchema,
  folderSchema,
  meSchema,
  messageListSchema,
  pageSchema,
  profileSchema,
  publicConfigSchema,
  radarSchema,
  reminderListSchema,
  reminderSchema,
  sharedDetailSchema,
  sentListSchema,
  sharedListSchema,
  shareListSchema,
  shareSchema,
  threadListSchema,
  threadSchema,
  uploadTicketSchema,
  type CreateDocument,
  type Language,
  type CreateFolder,
  type CreateReminder,
  type UpdateDocument,
  type UpdateField,
  type UpdateFolder,
  type UpdateMe,
  type UpdateReminder,
} from "@documind/shared";
import { z } from "zod";

export class ApiRequestError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function call(method: string, path: string, body?: unknown): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(`${webEnv.NEXT_PUBLIC_API_URL}/api/v1${path}`, {
      method,
      credentials: "include",
      ...(body !== undefined && {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    });
  } catch {
    throw new ApiRequestError(0, "Cannot reach the server. Check your connection and try again.");
  }
  if (res.status === 204) return undefined;
  const data: unknown = await res.json().catch(() => undefined);
  if (res.ok) return data;
  const parsed = apiErrorSchema.safeParse(data);
  throw new ApiRequestError(
    res.status,
    parsed.success ? parsed.data.error.message : "Something went wrong. Please try again.",
  );
}

const fileUrl = async (path: string) =>
  z.object({ url: z.string() }).parse(await call("GET", path)).url;

export const api = {
  config: async () => publicConfigSchema.parse(await call("GET", "/config")),
  me: async () => meSchema.parse(await call("GET", "/me")),
  profile: async () => profileSchema.parse(await call("GET", "/me/profile")),
  updateMe: async (input: UpdateMe) => meSchema.parse(await call("PATCH", "/me", input)),
  folders: async () => folderListSchema.parse(await call("GET", "/folders")).folders,
  createFolder: async (input: CreateFolder) =>
    folderSchema.parse(await call("POST", "/folders", input)),
  updateFolder: async (id: string, input: UpdateFolder) =>
    folderSchema.parse(await call("PATCH", `/folders/${id}`, input)),
  deleteFolder: async (id: string) => void (await call("DELETE", `/folders/${id}`)),

  documents: async (filter: { folder?: string; limit?: number; cursor?: string }) => {
    const query = new URLSearchParams(
      Object.entries(filter).flatMap(([key, value]) => (value ? [[key, String(value)]] : [])),
    );
    return documentListSchema.parse(await call("GET", `/documents?${query}`));
  },
  document: async (id: string) => documentDetailSchema.parse(await call("GET", `/documents/${id}`)),
  createDocument: async (input: CreateDocument) =>
    uploadTicketSchema.parse(await call("POST", "/documents", input)),
  completeDocument: async (id: string) =>
    documentSchema.parse(await call("POST", `/documents/${id}/complete`)),
  updateDocument: async (id: string, input: UpdateDocument) =>
    documentSchema.parse(await call("PATCH", `/documents/${id}`, input)),
  retryDocument: async (id: string) =>
    documentSchema.parse(await call("POST", `/documents/${id}/retry`)),
  deleteDocument: async (id: string) => void (await call("DELETE", `/documents/${id}`)),
  documentFile: (id: string) => fileUrl(`/documents/${id}/file`),
  documentPage: async (id: string, page: number) =>
    pageSchema.parse(await call("GET", `/documents/${id}/pages/${page}`)),
  explanation: async (id: string, language: Language) =>
    savedExplanationSchema.parse(
      await call("GET", `/documents/${id}/explanation?language=${language}`),
    ).explanation,
  explain: async (id: string, language: Language) =>
    savedExplanationSchema.parse(await call("POST", `/documents/${id}/explanation`, { language }))
      .explanation,
  updateField: async (id: string, input: UpdateField) =>
    reminderListSchema
      .extend({ field: fieldSchema })
      .parse(await call("PATCH", `/fields/${id}`, input)),

  shares: async (documentId: string) =>
    shareListSchema.parse(await call("GET", `/documents/${documentId}/shares`)).shares,
  /** `to` is a username or an email address. */
  shareDocument: async (documentId: string, to: string) =>
    shareSchema.parse(await call("POST", `/documents/${documentId}/shares`, { to })),
  stopSharing: async (documentId: string, shareId: string) =>
    void (await call("DELETE", `/documents/${documentId}/shares/${shareId}`)),
  sharedDocuments: async () => sharedListSchema.parse(await call("GET", "/shared")).documents,
  sentShares: async () => sentListSchema.parse(await call("GET", "/shared/sent")).shares,
  sharedDocument: async (id: string) =>
    sharedDetailSchema.parse(await call("GET", `/shared/${id}`)),
  sharedPage: async (id: string, page: number) =>
    pageSchema.parse(await call("GET", `/shared/${id}/pages/${page}`)),
  sharedFile: (id: string, download = false) =>
    fileUrl(`/shared/${id}/file${download ? "?download=1" : ""}`),
  saveShared: async (id: string) => void (await call("POST", `/shared/${id}/save`)),
  removeShared: async (id: string) => void (await call("DELETE", `/shared/${id}`)),

  radar: async () => radarSchema.parse(await call("GET", "/radar")),
  createReminder: async (input: CreateReminder) =>
    reminderSchema.parse(await call("POST", "/reminders", input)),
  updateReminder: async (id: string, input: UpdateReminder) =>
    reminderSchema.parse(await call("PATCH", `/reminders/${id}`, input)),
  deleteReminder: async (id: string) => void (await call("DELETE", `/reminders/${id}`)),

  threads: async () => threadListSchema.parse(await call("GET", "/threads")).threads,
  createThread: async (documentId: string | null) =>
    threadSchema.parse(await call("POST", "/threads", { documentId })),
  deleteThread: async (id: string) => void (await call("DELETE", `/threads/${id}`)),
  messages: async (id: string) =>
    messageListSchema.parse(await call("GET", `/threads/${id}/messages`)).messages,
  ask: async (id: string, question: string) =>
    messageListSchema.parse(await call("POST", `/threads/${id}/messages`, { question })).messages,

  deleteAccount: async (email: string) => void (await call("DELETE", "/account", { email })),
};

export const exportUrl = `${webEnv.NEXT_PUBLIC_API_URL}/api/v1/account/export`;

export const errorMessage = (error: unknown) =>
  error instanceof ApiRequestError ? error.message : "Something went wrong. Please try again.";
