import { randomUUID } from "node:crypto";
import { schema } from "@documind/db";
import { samplePdf, SAMPLES } from "@documind/ai/samples";
import { addDays, dateIn } from "@documind/shared";
import { userPrefix } from "@documind/storage";
import { eq } from "drizzle-orm";
import type request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, type TestApp } from "./helpers.ts";

type User = Awaited<ReturnType<TestApp["login"]>>;
const { documents, extractedFields, documentPages, chunks, fileDeletions, chatMessages, users } =
  schema;
const PDF = "application/pdf";

let t: TestApp;
let asha: User;
let ravi: User;
let pdf: Uint8Array;
beforeAll(async () => {
  t = await createTestApp();
  asha = await t.login();
  ravi = await t.login();
  pdf = await samplePdf(SAMPLES[0]!.lines);
});
afterAll(async () => {
  for (const user of [asha, ravi]) await t.storage.deletePrefix(userPrefix(user.id));
  t.storage.close();
  await t.database.drop();
});

async function upload(user: User, body = pdf, mimeType = PDF, filename = "bill.pdf") {
  const ticket = await user
    .call("post", "/api/v1/documents")
    .send({ filename, mimeType, sizeBytes: body.length })
    .expect(201);
  await fetch(ticket.body.uploadUrl, {
    method: "PUT",
    body: Buffer.from(body),
    headers: { "content-type": mimeType },
  });
  return ticket.body.id as string;
}

/** A document that was already read, with one unconfirmed due date. */
async function ready(user: User, extra: Partial<typeof documents.$inferInsert> = {}) {
  const id = randomUUID();
  const owner = { documentId: id, userId: user.id };
  await t.database.db.insert(documents).values({
    id,
    userId: user.id,
    title: "Electricity bill",
    storageKey: `users/${user.id}/docs/${id}/original.pdf`,
    mimeType: PDF,
    sizeBytes: 10,
    status: "ready",
    docType: "electricity_bill",
    pageCount: 1,
    createdAt: new Date(),
    ...extra,
  });
  await t.database.db.insert(documentPages).values({
    ...owner,
    pageNumber: 1,
    ocrUsed: false,
    text: "Late fee of Rs 50 applies after the due date.",
  });
  const [vector] = await t.ai.embed(["late fee"], "document");
  await t.database.db.insert(chunks).values({
    ...owner,
    pageNumber: 1,
    chunkIndex: 0,
    content: "Late fee of Rs 50 applies after the due date.",
    embedding: vector!,
    embeddingModel: t.ai.embeddingModel,
  });
  const dueOn = addDays(dateIn("Asia/Kolkata"), 20);
  const [field] = await t.database.db
    .insert(extractedFields)
    .values({
      ...owner,
      key: "due_date",
      label: "Due date",
      valueType: "date",
      rawValue: dueOn,
      normalizedValue: dueOn,
      pageNumber: 1,
      snippet: `Due date: ${dueOn}`,
      confidence: 0.9,
    })
    .returning();
  return { id, fieldId: field!.id, dueOn };
}

describe("uploading", () => {
  it("stores the file, checks it and queues it once", async () => {
    const id = await upload(asha);
    const done = await asha.call("post", `/api/v1/documents/${id}/complete`).expect(200);
    expect(done.body).toMatchObject({ id, title: "bill", status: "uploaded" });
    await asha.call("post", `/api/v1/documents/${id}/complete`).expect(200);
    expect(t.jobs.filter((j) => j.documentId === id)).toHaveLength(1);
    const file = await asha.call("get", `/api/v1/documents/${id}/file`).expect(200);
    expect((await (await fetch(file.body.url)).arrayBuffer()).byteLength).toBe(pdf.length);
  });

  it("refuses a file that is not what it claims to be, and deletes it", async () => {
    const id = await upload(asha, Buffer.from("<script>alert(1)</script>"));
    const res = await asha.call("post", `/api/v1/documents/${id}/complete`).expect(400);
    expect(res.body.error.code).toBe("wrong_file_type");
    await asha.call("get", `/api/v1/documents/${id}`).expect(404);
    expect(await t.storage.size(`users/${asha.id}/docs/${id}/original.pdf`)).toBeNull();
  });

  it("keeps the name and type a person gave, and finds them otherwise", async () => {
    const saved = async (extra: object) => {
      const { body } = await asha
        .call("post", "/api/v1/documents")
        .send({ filename: "scan 1.pdf", mimeType: PDF, sizeBytes: 10, ...extra })
        .expect(201);
      const [row] = await t.database.db.select().from(documents).where(eq(documents.id, body.id));
      return row;
    };
    expect(await saved({ title: " Papa's PAN ", docType: "pan_card" })).toMatchObject({
      title: "Papa's PAN",
      titleEdited: true,
      docType: "pan_card",
      docTypeLocked: true,
    });
    expect(await saved({})).toMatchObject({
      title: "scan 1",
      titleEdited: false,
      docType: null,
      docTypeLocked: false,
    });
  });

  it("notices a missing upload", async () => {
    const ticket = await asha
      .call("post", "/api/v1/documents")
      .send({ filename: "a.pdf", mimeType: PDF, sizeBytes: 500 });
    await asha.call("post", `/api/v1/documents/${ticket.body.id}/complete`).expect(409);
  });

  it.each([
    { mimeType: "text/html", sizeBytes: 10 },
    { mimeType: PDF, sizeBytes: 21 * 1024 * 1024 },
    { mimeType: PDF, sizeBytes: 0 },
  ])("refuses %o", async (file) => {
    await asha
      .call("post", "/api/v1/documents")
      .send({ filename: "a", ...file })
      .expect(400);
  });
});

describe("other people's documents", () => {
  it("are never visible or changeable", async () => {
    const { id, fieldId } = await ready(asha);
    const folder = await asha
      .call("post", "/api/v1/folders")
      .send({ name: "Private", kind: "general" });
    const thread = await asha.call("post", "/api/v1/threads").send({ documentId: id }).expect(201);
    const reminder = await asha
      .call("post", "/api/v1/reminders")
      .send({ title: "Mine", dueOn: "2030-01-01" })
      .expect(201);
    const base = `/api/v1/documents/${id}`;

    await ravi.call("get", base).expect(404);
    await ravi.call("get", `${base}/file`).expect(404);
    await ravi.call("get", `${base}/pages/1`).expect(404);
    await ravi.call("patch", base).send({ title: "x" }).expect(404);
    await ravi.call("post", `${base}/complete`).expect(404);
    await ravi.call("post", `${base}/retry`).expect(404);
    await ravi.call("delete", base).expect(404);
    await ravi.call("patch", `/api/v1/fields/${fieldId}`).send({ action: "confirm" }).expect(404);
    await ravi.call("post", "/api/v1/threads").send({ documentId: id }).expect(404);
    const threadUrl = `/api/v1/threads/${thread.body.id}`;
    await ravi.call("get", `${threadUrl}/messages`).expect(404);
    await ravi.call("post", `${threadUrl}/messages`).send({ question: "Late fee?" }).expect(404);
    await ravi.call("delete", threadUrl).expect(404);
    const reminderUrl = `/api/v1/reminders/${reminder.body.id}`;
    await ravi.call("patch", reminderUrl).send({ action: "done" }).expect(404);
    await ravi.call("delete", reminderUrl).expect(404);
    // Ravi cannot put a document into Asha's folder either.
    await ravi
      .call("post", "/api/v1/documents")
      .send({ filename: "a.pdf", mimeType: PDF, sizeBytes: 5, folderId: folder.body.id })
      .expect(404);

    expect((await ravi.call("get", "/api/v1/documents")).body.documents).toEqual([]);
    expect((await ravi.call("get", "/api/v1/radar")).body).toMatchObject({
      reminders: [],
    });
    await asha.call("get", base).expect(200);
  });

  it("never become a source for an answer", async () => {
    await ready(asha);
    const thread = await ravi.call("post", "/api/v1/threads").send({}).expect(201);
    const res = await ravi
      .call("post", `/api/v1/threads/${thread.body.id}/messages`)
      .send({ question: "What is the late fee?" })
      .expect(201);
    expect(res.body.messages[1]).toMatchObject({ status: "not_found", citations: [] });
  });
});

describe("the document list", () => {
  it("pages through everything exactly once", async () => {
    const user = await t.login();
    const createdAt = new Date();
    const ids = [];
    for (let i = 0; i < 5; i++) ids.push((await ready(user, { createdAt })).id);
    const seen: string[] = [];
    let cursor: string | null = "";
    while (cursor !== null) {
      const query: string = cursor && `&cursor=${cursor}`;
      const res = await user.call("get", `/api/v1/documents?limit=2${query}`).expect(200);
      seen.push(...res.body.documents.map((d: { id: string }) => d.id));
      cursor = res.body.nextCursor;
    }
    expect(seen.toSorted()).toEqual(ids.toSorted());
    await user.call("get", "/api/v1/documents?cursor=rubbish").expect(400);
  });

  it("filters by folder, and keeps documents when a folder is deleted", async () => {
    const user = await t.login();
    const folder = await user
      .call("post", "/api/v1/folders")
      .send({ name: "Home", kind: "general" });
    const { id } = await ready(user);
    await user
      .call("patch", `/api/v1/documents/${id}`)
      .send({ folderId: folder.body.id })
      .expect(200);
    const count = async (query: string) =>
      (await user.call("get", `/api/v1/documents?folder=${query}`)).body.documents.length;
    expect([await count(folder.body.id), await count("none")]).toEqual([1, 0]);
    await user.call("delete", `/api/v1/folders/${folder.body.id}`).expect(204);
    expect(await count("none")).toBe(1);
  });
});

describe("checking facts", () => {
  it("confirming a due date suggests one reminder, rejecting removes it", async () => {
    const { id, fieldId, dueOn } = await ready(asha);
    const url = `/api/v1/fields/${fieldId}`;
    const first = await asha.call("patch", url).send({ action: "confirm" }).expect(200);
    expect(first.body.field).toMatchObject({ status: "confirmed", editedByUser: false });
    expect(first.body.reminders).toMatchObject([
      { title: "Pay the electricity bill", dueOn, status: "suggested", remindAt: null },
    ]);
    const again = await asha.call("patch", url).send({ action: "confirm" }).expect(200);
    expect(again.body.reminders).toHaveLength(1);

    await asha.call("patch", url).send({ action: "reject" }).expect(200);
    const detail = await asha.call("get", `/api/v1/documents/${id}`).expect(200);
    expect(detail.body.reminders).toEqual([]);
    expect(detail.body.fields[0].status).toBe("rejected");
  });

  it("a corrected date moves the reminder", async () => {
    const { fieldId, dueOn } = await ready(asha);
    const url = `/api/v1/fields/${fieldId}`;
    const { body } = await asha.call("patch", url).send({ action: "confirm" });
    await asha
      .call("patch", `/api/v1/reminders/${body.reminders[0].id}`)
      .send({ action: "schedule" })
      .expect(200);
    const later = addDays(dueOn, 5);
    const [y, m, d] = later.split("-");
    const res = await asha
      .call("patch", url)
      .send({ action: "confirm", value: `${d}/${m}/${y}` })
      .expect(200);
    expect(res.body.field).toMatchObject({ value: later, editedByUser: true });
    expect(res.body.reminders).toMatchObject([{ dueOn: later, status: "scheduled" }]);
    await asha.call("patch", url).send({ action: "confirm", value: "31/02/2027" }).expect(400);
  });
});

describe("reading again", () => {
  it("starts a new run, but not while one is active", async () => {
    const { id } = await ready(asha);
    const url = `/api/v1/documents/${id}`;
    const res = await asha.call("patch", url).send({ docType: "warranty" }).expect(200);
    expect(res.body).toMatchObject({ docType: "warranty", status: "uploaded" });
    expect(t.jobs.filter((j) => j.documentId === id)).toHaveLength(1);
    await asha.call("post", `${url}/retry`).expect(409);
  });
});

describe("asking questions", () => {
  it("answers with a source, and marks unconfirmed facts", async () => {
    const user = await t.login();
    const { id, fieldId } = await ready(user);
    const thread = await user.call("post", "/api/v1/threads").send({}).expect(201);
    const url = `/api/v1/threads/${thread.body.id}/messages`;
    const ask = async (question: string) =>
      (await user.call("post", url).send({ question }).expect(201)).body.messages[1];

    const question = "When is the electricity bill due?";
    expect(await ask(question)).toMatchObject({
      status: "answered",
      confirmed: false,
      citations: [{ documentId: id, documentTitle: "Electricity bill", page: 1 }],
    });
    await user.call("patch", `/api/v1/fields/${fieldId}`).send({ action: "confirm" });
    expect(await ask(question)).toMatchObject({ confirmed: true });
    expect((await ask("What is the late fee?")).content).toContain("Rs 50");
    expect(await ask("Who won the cricket match?")).toMatchObject({ status: "not_found" });
    const threads = await user.call("get", "/api/v1/threads");
    expect(threads.body.threads[0].title).toBe(question);

    // Deleting the document removes the answers that quoted it.
    await user.call("delete", `/api/v1/documents/${id}`).expect(204);
    const messages = (await user.call("get", url).expect(200)).body.messages;
    expect(JSON.stringify(messages)).not.toContain("Rs 50");
    expect(messages[1]).toMatchObject({ status: "removed", citations: [] });
  });
});

describe("deleting and exporting", () => {
  it("deletes a document with everything that belongs to it", async () => {
    const id = await upload(asha);
    await asha.call("post", `/api/v1/documents/${id}/complete`).expect(200);
    await asha.call("delete", `/api/v1/documents/${id}`).expect(204);
    const prefix = `users/${asha.id}/docs/${id}/`;
    expect(await t.storage.size(`${prefix}original.pdf`)).toBeNull();
    const queued = await t.database.db
      .select()
      .from(fileDeletions)
      .where(eq(fileDeletions.prefix, prefix));
    expect(queued).toHaveLength(1);
  });

  it("exports all data and files as a ZIP", async () => {
    const user = await t.login();
    const id = await upload(user);
    await user.call("post", `/api/v1/documents/${id}/complete`).expect(200);
    const res = await user.call("get", "/api/v1/account/export").buffer().parse(binary).expect(200);
    const zip = res.body as Buffer;
    expect(zip.subarray(0, 2).toString()).toBe("PK");
    expect(zip.includes("data.json")).toBe(true);
    expect(zip.includes(`files/bill (${id.slice(0, 8)}).pdf`)).toBe(true);
    await t.storage.deletePrefix(userPrefix(user.id));
  });

  it("deletes the whole account only after typing the right email", async () => {
    const user = await t.login();
    const id = await upload(user);
    await user.call("post", `/api/v1/documents/${id}/complete`).expect(200);
    await user.call("delete", "/api/v1/account").send({ email: "wrong@example.com" }).expect(400);
    await user.call("delete", "/api/v1/account").send({ email: user.email }).expect(204);
    await user.call("get", "/api/v1/me").expect(401);
    const { db } = t.database;
    expect(await db.$count(users, eq(users.id, user.id))).toBe(0);
    expect(await db.$count(documents, eq(documents.userId, user.id))).toBe(0);
    expect(await db.$count(chatMessages, eq(chatMessages.userId, user.id))).toBe(0);
    expect(await t.storage.size(`users/${user.id}/docs/${id}/original.pdf`)).toBeNull();
  });
});

function binary(res: request.Response, done: (error: Error | null, body: Buffer) => void) {
  const parts: Buffer[] = [];
  const stream = res as unknown as NodeJS.ReadableStream;
  stream.on("data", (part: Buffer) => parts.push(part));
  stream.on("end", () => done(null, Buffer.concat(parts)));
}
