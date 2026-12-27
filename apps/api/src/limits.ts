import { createHash } from "node:crypto";
import type { Redis } from "ioredis";
import { HttpError } from "./errors.ts";

/** Counts uses of something per person. Returns false once the maximum is passed. */
export function createLimit(
  redis: Redis,
  options: { name: string; max: number; windowSeconds: number },
) {
  return async (who: string): Promise<boolean> => {
    // Hashed, so no email address is stored in Redis.
    const hash = createHash("sha256").update(who.trim().toLowerCase()).digest("hex");
    const key = `limit:${options.name}:${hash}`;
    const results = await redis.multi().incr(key).expire(key, options.windowSeconds, "NX").exec();
    return Number(results?.[0]?.[1]) <= options.max;
  };
}
export type Limit = ReturnType<typeof createLimit>;

export interface Limits {
  /** Adding a file or reading one again. */
  read: Limit;
  question: Limit;
  /** Giving someone else access to a document. */
  share: Limit;
  /** Adding someone, which sends them a notice. */
  friend: Limit;
  /** Looking for people. */
  people: Limit;
}

export function createLimits(redis: Redis): Limits {
  return {
    read: createLimit(redis, { name: "read", max: 100, windowSeconds: 60 * 60 }),
    question: createLimit(redis, { name: "question", max: 60, windowSeconds: 60 * 60 }),
    share: createLimit(redis, { name: "share", max: 30, windowSeconds: 60 * 60 }),
    friend: createLimit(redis, { name: "friend", max: 60, windowSeconds: 60 * 60 }),
    people: createLimit(redis, { name: "people", max: 600, windowSeconds: 60 * 60 }),
  };
}

/** Password attempts per email address. A new password by email code still works after this. */
export const createPasswordLimit = (redis: Redis) =>
  createLimit(redis, { name: "password", max: 10, windowSeconds: 15 * 60 });

/** Email codes per email address, whatever IP they are requested from. */
export const createCodeLimit = (redis: Redis) =>
  createLimit(redis, { name: "login-code", max: 5, windowSeconds: 15 * 60 });

export async function enforce(limit: Limit, userId: string) {
  if (!(await limit(userId))) {
    throw new HttpError(429, "too_many_requests", "That is a lot at once. Try again in an hour.");
  }
}
