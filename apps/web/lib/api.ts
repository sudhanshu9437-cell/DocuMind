import { webEnv } from "@documind/config/web";
import {
  apiErrorSchema,
  askEventSchema,
  documentDetailSchema,
  savedExplanationSchema,
  documentListSchema,
  documentSchema,
  fieldSchema,
  folderListSchema,
  folderSchema,
  friendListSchema,
  meSchema,
  messageListSchema,
  noticesSchema,
  pageSchema,
  peopleListSchema,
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
  type AskEvent,
  type CreateDocument,
  type DocumentType,
  type Message,
  type Language,
  type CreateFolder,
  type CreateReminder,
  type UpdateDocument,
  type UpdateField,
  type UpdateFolder,
  type UpdateMe,
  type UpdateReminder,
  type UpdateThread,
} from "@documind/shared";
import { z } from "zod";

export class ApiRequestError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function send(
  method: string,
  path: string,
  body?: unknown,
  extra: { accept?: string; signal?: AbortSignal } = {},
): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${webEnv.NEXT_PUBLIC_API_URL}/api/v1${path}`, {
      method,
      credentials: "include",
      signal: extra.signal,
      headers: {
        ...(body !== undefined && { "Content-Type": "application/json" }),
        ...(extra.accept && { Accept: extra.accept }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  } catch (error) {
    if (extra.signal?.aborted) throw error;
    throw new ApiRequestError(0, "Cannot reach the server. Check your connection and try again.");
  }
  if (res.ok) return res;
  const data: unknown = await res.json().catch(() => undefined);
  const parsed = apiErrorSchema.safeParse(data);
  throw new ApiRequestError(
    res.status,
    parsed.success ? parsed.data.error.message : "Something went wrong. Please try again.",
  );
}

async function call(method: string, path: string, body?: unknown): Promise<unknown> {
  const res = await send(method, path, body);
  return res.status === 204 ? undefined : res.json().catch(() => undefined);
}

/** Asks a question and reports progress. Aborting the signal stops it, and nothing is saved. */
async function ask(
  threadId: string,
  input: { question: string; replaces?: string },
  onProgress: (event: AskEvent) => void,
  signal: AbortSignal,
): Promise<Message[]> {
  const res = await send("POST", `/threads/${threadId}/messages`, input, {
    accept: "application/x-ndjson",
    signal,
  });
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "";
  for (;;) {
    const { done, value } = await reader.read();
    const lines = (rest + (value ?? "")).split("\n");
    rest = lines.pop()!;
    for (const line of lines) {
      const event = askEventSchema.parse(JSON.parse(line));
      if (event.type === "done") return event.messages;
      if (event.type === "error") throw new ApiRequestError(503, event.message);
      onProgress(event);
    }
    if (done) throw new ApiRequestError(0, "The connection was lost. Please try again.");
  }
}

export interface DocumentFilter {
  folder?: string;
  type?: DocumentType;
  starred?: boolean;
  q?: string;
  limit?: number;
  cursor?: string;
}

const fileUrl = async (path: string) =>
  z.object({ url: z.string() }).parse(await call("GET", path)).url;

export const api = {
  config: async () => publicConfigSchema.parse(await call("GET", "/config")),
  me: async () => meSchema.parse(await call("GET", "/me")),
  profile: async () => profileSchema.parse(await call("GET", "/me/profile")),
  updateMe: async (input: UpdateMe) => meSchema.parse(await call("PATCH", "/me", input)),
  notices: async () => noticesSchema.parse(await call("GET", "/me/notices")),

  friends: async () => friendListSchema.parse(await call("GET", "/friends")).friends,
  findPeople: async (text: string) =>
    peopleListSchema.parse(await call("GET", `/friends/search?q=${encodeURIComponent(text)}`))
      .people,
  addFriend: async (id: string) => void (await call("POST", "/friends", { id })),
  skipFriend: async (id: string) => void (await call("POST", `/friends/${id}/skip`)),
  removeFriend: async (id: string) => void (await call("DELETE", `/friends/${id}`)),

  folders: async () => folderListSchema.parse(await call("GET", "/folders")).folders,
  folderOverview: async () => folderListSchema.parse(await call("GET", "/folders")),
  createFolder: async (input: CreateFolder) =>
    folderSchema.parse(await call("POST", "/folders", input)),
  updateFolder: async (id: string, input: UpdateFolder) =>
    folderSchema.parse(await call("PATCH", `/folders/${id}`, input)),
  deleteFolder: async (id: string) => void (await call("DELETE", `/folders/${id}`)),

  documents: async (filter: DocumentFilter) => {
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

  threads: async (search = "") =>
    threadListSchema.parse(await call("GET", `/threads?q=${encodeURIComponent(search)}`)).threads,
  thread: async (id: string) => threadSchema.parse(await call("GET", `/threads/${id}`)),
  createThread: async (documentId: string | null) =>
    threadSchema.parse(await call("POST", "/threads", { documentId })),
  updateThread: async (id: string, input: UpdateThread) =>
    threadSchema.parse(await call("PATCH", `/threads/${id}`, input)),
  deleteThread: async (id: string) => void (await call("DELETE", `/threads/${id}`)),
  messages: async (id: string) =>
    messageListSchema.parse(await call("GET", `/threads/${id}/messages`)).messages,
  ask,

  deleteAccount: async (email: string) => void (await call("DELETE", "/account", { email })),
};

export const exportUrl = `${webEnv.NEXT_PUBLIC_API_URL}/api/v1/account/export`;

export const errorMessage = (error: unknown) =>
  error instanceof ApiRequestError ? error.message : "Something went wrong. Please try again.";
