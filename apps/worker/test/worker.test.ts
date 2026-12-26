import { randomUUID } from "node:crypto";
import { createLocalProvider, AiUnavailableError, type AiProvider } from "@documind/ai";
import { samplePdf, SAMPLES } from "@documind/ai/samples";
import { env } from "@documind/config";
import { createVault, schema } from "@documind/db";
import { createTestDb } from "@documind/db/testing";
import type { Email } from "@documind/email";
import { createStorage, documentPrefix, storageOptions, userPrefix } from "@documind/storage";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanUp, processDocument } from "../src/process.ts";
import { sendDueReminders } from "../src/reminders.ts";

const { users, documents, documentPages, extractedFields, chunks, reminders, fileDeletions } =
  schema;
const storage = createStorage(storageOptions(env));
const ai = createLocalProvider();
const vault = createVault("test-secret");
const userId = randomUUID();
const bill = SAMPLES[0]!;
let database: Awaited<ReturnType<typeof createTestDb>>;
let db: (typeof database)["db"];

beforeAll(async () => {
  database = await createTestDb();
  db = database.db;
  await db.insert(users).values({ id: userId, name: "Asha", email: "asha@example.com" });
});
afterAll(async () => {
  await storage.deletePrefix(userPrefix(userId));
  storage.close();
  await ai.close();
  await database.drop();
});

async function uploaded(
  bytes: Uint8Array,
  extra: Partial<typeof documents.$inferInsert> = {},
): Promise<typeof documents.$inferSelect> {
  const id = randomUUID();
  const storageKey = `${documentPrefix(userId, id)}original.pdf`;
  await storage.put(storageKey, bytes, "application/pdf");
  const [doc] = await db
    .insert(documents)
    .values({
      id,
      userId,
      storageKey,
      title: "scan",
      mimeType: "application/pdf",
      sizeBytes: bytes.length,
      status: "uploaded",
      ...extra,
    })
    .returning();
  return doc!;
}
const run = (doc: { id: string; runId: string }, provider: AiProvider = ai, number = 1) =>
  processDocument(
    { db, storage, ai: provider, vault },
    { documentId: doc.id, runId: doc.runId },
    { number, isLast: number === 3 },
  );
const load = async (id: string) =>
  (await db.select().from(documents).where(eq(documents.id, id)))[0]!;
const facts = (id: string) =>
  db.select().from(extractedFields).where(eq(extractedFields.documentId, id));

describe("processing", () => {
  it("keeps ID numbers only encrypted, and a corrected one stays", async () => {
    const pan = SAMPLES.find((s) => s.name === "pan-card")!;
    const doc = await uploaded(await samplePdf(pan.lines));
    expect(await run(doc)).toBe("done");
    const numbers = () =>
      db.select().from(schema.idNumbers).where(eq(schema.idNumbers.documentId, doc.id));
    const [saved] = await numbers();
    expect(saved).toMatchObject({ key: "pan_number", kind: "pan", pageNumber: 1 });
    expect(vault.open(saved!.sealed, saved!)).toBe("ABCPS1234F");
    expect(vault.open(saved!.sealed, { userId, documentId: randomUUID() })).toBeNull();
    const text = await db.select().from(chunks).where(eq(chunks.documentId, doc.id));
    expect(JSON.stringify([await facts(doc.id), text, saved])).not.toContain("ABCPS1234F");

    const place = { userId, documentId: doc.id };
    await db
      .update(schema.idNumbers)
      .set({ sealed: vault.seal("ABCPS1234X", place) })
      .where(eq(schema.idNumbers.documentId, doc.id));
    await db
      .update(extractedFields)
      .set({ editedByUser: true, status: "confirmed" })
      .where(and(eq(extractedFields.documentId, doc.id), eq(extractedFields.key, "pan_number")));
    await db.update(documents).set({ status: "uploaded" }).where(eq(documents.id, doc.id));
    expect(await run(doc)).toBe("done");
    expect((await numbers()).map((n) => vault.open(n.sealed, n))).toEqual(["ABCPS1234X"]);
  });

  it("reads a document, and running it again does not duplicate anything", async () => {
    const doc = await uploaded(await samplePdf(bill.lines));
    expect(await run(doc)).toBe("done");
    expect(await load(doc.id)).toMatchObject({
      status: "ready",
      docType: "electricity_bill",
      pageCount: 1,
    });
    expect(await facts(doc.id)).toHaveLength(Object.keys(bill.expected).length);
    expect(await storage.size(`${documentPrefix(userId, doc.id)}pages/1.webp`)).toBeGreaterThan(0);
    // The same job delivered twice is ignored.
    expect(await run(doc)).toBe("skipped");

    // What the user has decided survives a second reading.
    const byKey = (key: string) =>
      and(eq(extractedFields.documentId, doc.id), eq(extractedFields.key, key));
    await db
      .update(extractedFields)
      .set({ status: "confirmed", normalizedValue: "2027-01-20", editedByUser: true })
      .where(byKey("due_date"));
    await db.update(extractedFields).set({ status: "rejected" }).where(byKey("amount_due"));
    const runId = randomUUID();
    await db
      .update(documents)
      .set({ status: "uploaded", runId, title: "My bill", titleEdited: true })
      .where(eq(documents.id, doc.id));
    expect(await run({ id: doc.id, runId })).toBe("done");
    const after = await facts(doc.id);
    expect(after).toHaveLength(Object.keys(bill.expected).length);
    expect(after.find((f) => f.key === "due_date")).toMatchObject({
      normalizedValue: "2027-01-20",
      status: "confirmed",
    });
    expect(after.find((f) => f.key === "amount_due")!.status).toBe("rejected");
    expect((await load(doc.id)).title).toBe("My bill");
    expect(await db.$count(documentPages, eq(documentPages.documentId, doc.id))).toBe(1);
    expect(await db.$count(chunks, eq(chunks.documentId, doc.id))).toBe(1);
  });

  it("explains a broken file without trying again", async () => {
    const doc = await uploaded(Buffer.from("%PDF-1.7 broken"));
    expect(await run(doc)).toBe("failed");
    expect(await load(doc.id)).toMatchObject({ status: "failed", errorCode: "unreadable_file" });
  });

  it("tries again when the AI is down, then gives a clear reason", async () => {
    const doc = await uploaded(await samplePdf(bill.lines));
    const down: AiProvider = {
      ...ai,
      classify: () => Promise.reject(new AiUnavailableError("down")),
    };
    await expect(run(doc, down, 1)).rejects.toThrow("down");
    expect((await load(doc.id)).status).toBe("processing");
    expect(await run(doc, down, 3)).toBe("failed");
    expect((await load(doc.id)).errorCode).toBe("ai_unavailable");
  });

  it("leaves nothing behind when the document is deleted while it is being read", async () => {
    const doc = await uploaded(await samplePdf(bill.lines));
    const deleting: AiProvider = {
      ...ai,
      classify: async (pages) => {
        await db.delete(documents).where(eq(documents.id, doc.id));
        return ai.classify(pages);
      },
    };
    expect(await run(doc, deleting)).toBe("skipped");
    await cleanUp({ db, storage, enqueue: async () => {} });
    expect(await storage.size(`${documentPrefix(userId, doc.id)}pages/1.webp`)).toBeNull();
    expect(await db.$count(chunks, eq(chunks.documentId, doc.id))).toBe(0);
  });
});

it("cleans up lost jobs, unfinished uploads and old file deletions", async () => {
  const old = new Date(Date.now() - 25 * 60 * 60_000);
  const body = Buffer.from("x");
  const lost = await uploaded(body, { updatedAt: old });
  const crashed = await uploaded(body, { status: "processing", updatedAt: old });
  const fresh = await uploaded(body);
  const abandoned = await uploaded(body, { status: "pending_upload", createdAt: old });
  const [sweep] = await db
    .insert(fileDeletions)
    .values({ prefix: documentPrefix(userId, randomUUID()), createdAt: old })
    .returning();
  const enqueue = vi.fn(async () => {});
  await cleanUp({ db, storage, enqueue });
  const queued = enqueue.mock.calls.flat().map((j) => (j as { documentId: string }).documentId);
  expect(queued.toSorted()).toEqual([lost.id, crashed.id].toSorted());
  expect(queued).not.toContain(fresh.id);
  expect(await load(abandoned.id)).toBeUndefined();
  expect(await db.$count(fileDeletions, eq(fileDeletions.id, sweep!.id))).toBe(0);
  await cleanUp({ db, storage, enqueue });
  expect(await storage.size(abandoned.storageKey)).toBeNull();
});

describe("reminders", () => {
  const sent: Email[] = [];
  const errors: unknown[] = [];
  let fail = false;
  const email = {
    send: async (message: Email) => {
      if (fail) throw new Error("mail server down");
      sent.push(message);
    },
  };
  const send = (now: string) =>
    sendDueReminders({
      db,
      email,
      appName: "DocuMind",
      appUrl: "http://localhost:3000",
      now: new Date(now),
      onError: (error) => void errors.push(error),
    });
  const add = async (remindAt: string, dueOn: string) => {
    const [row] = await db
      .insert(reminders)
      .values({
        userId,
        title: "Pay the bill\nBcc: x",
        dueOn,
        remindAt: new Date(remindAt),
        status: "scheduled",
        idempotencyKey: randomUUID(),
      })
      .returning();
    return row!.id;
  };
  const get = async (id: string) =>
    (await db.select().from(reminders).where(eq(reminders.id, id)))[0]!;

  it("sends once, even with two workers, and plans the next one", async () => {
    const id = await add("2027-01-24T03:30:00Z", "2027-01-31");
    expect(await send("2027-01-24T03:29:00Z")).toBe(0);
    const now = "2027-01-24T03:30:30Z";
    const counts = await Promise.all([send(now), send(now)]);
    expect(counts[0]! + counts[1]!).toBe(1);
    await send(now);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      to: "asha@example.com",
      subject: "Pay the bill Bcc: x: due in 7 days",
    });
    expect(await get(id)).toMatchObject({
      status: "sent",
      remindAt: new Date("2027-01-30T03:30:00Z"),
    });
    expect(await send("2027-01-30T03:30:00Z")).toBe(1);
    expect((await get(id)).remindAt).toBeNull();
  });

  it("tries again after a mail failure", async () => {
    sent.length = 0;
    await add("2027-03-01T03:30:00Z", "2027-03-02");
    fail = true;
    expect(await send("2027-03-01T03:31:00Z")).toBe(0);
    expect(errors).toHaveLength(1);
    fail = false;
    expect(await send("2027-03-01T03:32:00Z")).toBe(1);
    expect(sent[0]!.subject).toContain("due tomorrow");
  });
});
