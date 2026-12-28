import { MIME_EXTENSIONS, type FileMime } from "@documind/shared";
import { api, ApiRequestError } from "./api";

export interface ShareableDocument {
  id: string;
  title: string;
  mimeType: string;
}

/** Gets the original, named after the document so the other person knows what it is. */
export async function loadOriginal(document: ShareableDocument): Promise<File> {
  const url = await api.documentFile(document.id);
  const blob = await fetch(url)
    .then((res) => (res.ok ? res.blob() : null))
    .catch(() => null);
  if (!blob) throw new ApiRequestError(0, "Could not get the file. Please try again.");
  // Signs that are not allowed in file names.
  const name = document.title.replace(/[\\/:*?"<>|\p{Cc}]/gu, "-");
  const extension = MIME_EXTENSIONS[document.mimeType as FileMime];
  return new File([blob], `${name}.${extension}`, { type: document.mimeType });
}

/** Phones, and Chrome, Edge and Safari on computers, can hand a file to an app such as WhatsApp. */
export function hasShareMenu(document: ShareableDocument): boolean {
  const extension = MIME_EXTENSIONS[document.mimeType as FileMime];
  const example = new File(["x"], `x.${extension}`, { type: document.mimeType });
  return Boolean(navigator.canShare?.({ files: [example] }));
}

/** "again" means the file took so long to load that the browser wants a new tap. */
export async function openShareMenu(file: File): Promise<"done" | "again"> {
  try {
    await navigator.share({ files: [file] });
  } catch (error) {
    const { name } = error as Error;
    if (name === "NotAllowedError") return "again";
    if (name !== "AbortError") throw error; // AbortError: the user closed the menu
  }
  return "done";
}

/** Only when the user asks for it. Sharing itself never saves anything. */
export function saveFile(file: File) {
  const url = URL.createObjectURL(file);
  const link = window.document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
