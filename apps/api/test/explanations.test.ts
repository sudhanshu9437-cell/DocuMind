import { randomUUID } from "node:crypto";
import { AiUnavailableError, createLocalProvider, type AiProvider } from "@documind/ai";
import { schema } from "@documind/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createTestApp, type TestApp } from "./helpers.ts";

type User = Awaited<ReturnType<TestApp["login"]>>;
const { documents, documentPages, documentExplanations, extractedFields } = schema;

const explain = vi.fn<AiProvider["explain"]>();
let t: TestApp;
let asha: User;
beforeAll(async () => {
  t = await createTestApp({ ai: { ...createLocalProvider(), explain } });
  asha = await t.login();
});
afterAll(() => t.database.drop());
beforeEach(() => {
  explain.mockReset().mockImplementation(async ({ sources }) => ({
    overview: "This is a bill.",
    points: [
      { heading: "Pay on time", text: "Late fee applies.", sourceId: "P1", quote: "Late fee" },
      ...(sources.some((s) => s.text.includes("₹1,500"))
        ? [{ heading: "Amount", text: "Pay ₹1,500.", sourceId: "F1", quote: "Amount due: ₹1,500" }]
        : []),
    ],
  }));
});

async function bill(status: "ready" | "processing" = "ready") {
  const id = randomUUID();
  const owner = { documentId: id, userId: asha.id };
  await t.database.db.insert(documents).values({
    id,
    userId: asha.id,
    title: "Bill",
    storageKey: `users/${asha.id}/docs/${id}/original.pdf`,
    mimeType: "application/pdf",
    sizeBytes: 1,
    status,
  });
  await t.database.db
    .insert(documentPages)
    .values({ ...owner, pageNumber: 1, text: "Late fee applies.", ocrUsed: false });
  const [field] = await t.database.db
    .insert(extractedFields)
    .values({
      ...owner,
      key: "amount_due",
      label: "Amount due",
      valueType: "amount",
      rawValue: "1486",
      normalizedValue: "1486",
      confidence: 0.9,
    })
    .returning();
  return { id, url: `/api/v1/documents/${id}/explanation`, fieldId: field!.id };
}

it("writes once per language and expires when a fact is corrected", async () => {
  const { id, url, fieldId } = await bill();
  const read = async () =>
    (await asha.call("get", `${url}?language=en`).expect(200)).body.explanation;
  expect(await read()).toBeNull();
  await asha.call("post", url).send({ language: "en" }).expect(201);
  await asha.call("post", url).send({ language: "en" }).expect(200);
  expect(explain).toHaveBeenCalledTimes(1);
  expect((await read()).points).toEqual([
    { heading: "Pay on time", text: "Late fee applies.", page: 1, quote: "Late fee" },
  ]);

  await asha
    .call("patch", `/api/v1/fields/${fieldId}`)
    .send({ action: "confirm", value: "1500" })
    .expect(200);
  expect(await read()).toBeNull();
  await asha.call("post", url).send({ language: "en" }).expect(201);
  expect((await read()).points).toHaveLength(2);

  await asha.call("delete", `/api/v1/documents/${id}`).expect(204);
  const left = eq(documentExplanations.documentId, id);
  expect(await t.database.db.$count(documentExplanations, left)).toBe(0);
});

it("is private, and checks its input", async () => {
  const { url } = await bill();
  const ravi = await t.login();
  await ravi.call("get", `${url}?language=en`).expect(404);
  await ravi.call("post", url).send({ language: "en" }).expect(404);
  await asha.call("post", url).send({ language: "fr" }).expect(400);
  expect(explain).not.toHaveBeenCalled();
});

it("explains every way it can fail", async () => {
  const waiting = await bill("processing");
  await asha.call("post", waiting.url).send({ language: "en" }).expect(409);
  const { id, url } = await bill();
  explain.mockRejectedValueOnce(new AiUnavailableError("down"));
  await asha.call("post", url).send({ language: "en" }).expect(503);
  explain.mockResolvedValue({ overview: "Pay ₹9,999.", points: [] });
  await asha.call("post", url).send({ language: "en" }).expect(502);
  // Deleted while the explanation is being written.
  explain.mockImplementation(async () => {
    await t.database.db.delete(documents).where(eq(documents.id, id));
    return {
      overview: "This is a bill.",
      points: [{ heading: "Fee", text: "Late fee.", sourceId: "P1", quote: "Late fee" }],
    };
  });
  await asha.call("post", url).send({ language: "en" }).expect(404);
});
