import { z } from "zod";
import { HttpError, notFound } from "../errors.ts";

/** An id from the URL. A malformed one gets the same answer as an unknown one. */
export function parseId(value: unknown): string {
  const result = z.uuid().safeParse(value);
  if (!result.success) throw notFound();
  return result.data;
}

/** The database error for "this value already exists". */
export const isDuplicate = (error: unknown) =>
  (error as { cause?: { code?: string } }).cause?.code === "23505";

const cursorSchema = z.tuple([z.iso.datetime(), z.uuid()]);
export const encodeCursor = (row: { createdAt: Date; id: string }) =>
  Buffer.from(JSON.stringify([row.createdAt.toISOString(), row.id])).toString("base64url");
export function decodeCursor(value: string): { createdAt: Date; id: string } {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, "base64url").toString());
    const [createdAt, id] = cursorSchema.parse(parsed);
    return { createdAt: new Date(createdAt), id };
  } catch {
    throw new HttpError(400, "invalid_input", "This page link is not valid.");
  }
}

/** Finds text anywhere in a value. Signs that are special in SQL are taken literally. */
export const likePattern = (text: string) => `%${text.replace(/[\\%_]/g, "\\$&")}%`;
