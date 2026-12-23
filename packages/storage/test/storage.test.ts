import { randomUUID } from "node:crypto";
import { env } from "@documind/config";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createStorage, documentPrefix, storageOptions, userPrefix } from "../src/index.ts";

const storage = createStorage(storageOptions(env));
const userId = randomUUID();
const prefix = documentPrefix(userId, randomUUID());
const key = `${prefix}original.pdf`;
beforeAll(() => storage.setup(env.APP_URL));
afterAll(async () => {
  await storage.deletePrefix(userPrefix(userId));
  storage.close();
});

it("accepts only the promised type and size", async () => {
  const url = await storage.signUpload(key, "application/pdf", 5);
  const put = (body: string, type: string) =>
    fetch(url, { method: "PUT", body, headers: { "content-type": type } }).then((r) => r.status);
  expect(await put("12345", "text/html")).toBe(403);
  expect(await put("too long", "application/pdf")).toBe(403);
  expect(await put("12345", "application/pdf")).toBe(200);
  expect(await storage.size(key)).toBe(5);
  expect(Buffer.from(await storage.get(key, 3)).toString()).toBe("123");
});

it("is private without a signature", async () => {
  expect((await fetch(`${env.S3_ENDPOINT}/${env.S3_BUCKET}/${key}`)).status).toBe(403);
  const res = await fetch(await storage.signDownload(key, "Papa's बिल.pdf"));
  expect(await res.text()).toBe("12345");
});

it("only allows browser uploads from the web app", async () => {
  const url = await storage.signUpload(key, "application/pdf", 5);
  const preflight = (origin: string) =>
    fetch(url, {
      method: "OPTIONS",
      headers: { Origin: origin, "Access-Control-Request-Method": "PUT" },
    }).then((r) => r.headers.get("access-control-allow-origin"));
  expect(await preflight(env.APP_URL)).toBe(env.APP_URL);
  expect(await preflight("https://evil.example")).toBeNull();
});

it("deletes everything of one document and nothing else", async () => {
  const other = `${documentPrefix(userId, randomUUID())}original.pdf`;
  await storage.put(other, Buffer.from("x"), "application/pdf");
  await storage.deletePrefix(prefix);
  expect(await storage.size(key)).toBeNull();
  expect(await storage.size(other)).toBe(1);
  await expect(storage.deletePrefix("users/")).rejects.toThrow("wide prefix");
});
