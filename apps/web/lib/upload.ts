import type { CreateDocument, FileMime } from "@documind/shared";
import { api, ApiRequestError } from "./api";

export type UploadDetails = Pick<CreateDocument, "folderId" | "title" | "docType">;

export const describeFile = (file: File) => ({
  filename: file.name,
  mimeType: file.type as FileMime, // other types are refused with a clear message
  sizeBytes: file.size,
});

/** Sends one file straight to storage, then asks the API to check and read it. */
export async function uploadFile(
  file: File,
  details: UploadDetails,
  onProgress: (percent: number) => void,
) {
  const ticket = await api.createDocument({ ...describeFile(file), ...details });
  await put(ticket.uploadUrl, file, onProgress);
  return api.completeDocument(ticket.id);
}

/** Uses XMLHttpRequest because fetch cannot report upload progress. */
function put(url: string, file: File, onProgress: (percent: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const failed = () =>
      reject(new ApiRequestError(0, "The upload stopped. Check your connection and try again."));
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    request.setRequestHeader("Content-Type", file.type);
    request.upload.onprogress = (e) => onProgress(Math.round((e.loaded / e.total) * 100));
    request.onload = () => (request.status < 300 ? resolve() : failed());
    request.onerror = failed;
    request.send(file);
  });
}
