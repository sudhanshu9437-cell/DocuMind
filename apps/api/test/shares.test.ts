import { randomUUID } from "node:crypto";
import { samplePdf, SAMPLES } from "@documind/ai/samples";
import { schema } from "@documind/db";
import { userPrefix } from "@documind/storage";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createTestApp, type TestApp } from "./helpers.ts";

type User = Awaited<ReturnType<TestApp["login"]>>;
const { documents, documentPages, extractedFields, documentShares } = schema;

let t: TestApp;
let pdf: Uint8Array;
const people: User[] = [];
const login = async (email?: string) => {
  const user = await t.login(email);
  people.push(user);
  return user;
};
beforeAll(async () => {
  t = await createTestApp();
  pdf = await samplePdf(SAMPLES[0]!.lines);
});
afterAll(async () => {
  for (const user of people) await t.storage.deletePrefix(userPrefix(user.id));
  t.storage.close();
  await t.database.drop();
});

/** A document that was already read, with its file, one page, one good and one rejected fact. */
async function ready(user: User) {
  const id = randomUUID();
  const owner = { documentId: id, userId: user.id };
  const storageKey = `users/${user.id}/docs/${id}/original.pdf`;
  await t.storage.put(storageKey, pdf, "application/pdf");
  await t.database.db.insert(documents).values({
    id,
    userId: user.id,
    title: "Electricity bill",
    storageKey,
    mimeType: "application/pdf",
    sizeBytes: pdf.length,
    status: "ready",
    docType: "electricity_bill",
    pageCount: 1,
  });
  await t.database.db
    .insert(documentPages)
    .values({ ...owner, pageNumber: 1, ocrUsed: false, text: "Units: 214" });
  const fact = { ...owner, valueType: "text" as const, confidence: 0.9 };
  await t.database.db.insert(extractedFields).values([
    { ...fact, key: "units_consumed", label: "Units", rawValue: "214", normalizedValue: "214" },
    {
      ...fact,
      key: "provider",
      label: "Provider",
      rawValue: "Wrong",
      normalizedValue: "Wrong",
      status: "rejected",
    },
  ]);
  return id;
}

async function share(owner: User, id: string, to: string) {
  const res = await owner.call("post", `/api/v1/documents/${id}/shares`).send({ to }).expect(201);
  return res.body.id as string;
}
const usernameOf = async (user: User) =>
  (await user.call("get", "/api/v1/me").expect(200)).body.username as string;
const listFor = async (user: User) =>
  (await user.call("get", "/api/v1/shared").expect(200)).body.documents as { id: string }[];

it("lets exactly one other person see, open and download a document", async () => {
  const [asha, ravi, eve] = [await login(), await login(), await login()];
  const id = await ready(asha);
  // Written differently on purpose: upper and lower case do not matter.
  const shareId = await share(asha, id, ` ${ravi.email.toUpperCase()} `);
  const url = `/api/v1/shared/${shareId}`;

  expect(await listFor(ravi)).toMatchObject([
    { id: shareId, title: "Electricity bill", sharedBy: { username: await usernameOf(asha) } },
  ]);
  const detail = (await ravi.call("get", url).expect(200)).body;
  expect(detail.fields.map((f: { key: string }) => f.key)).toEqual(["units_consumed"]);
  expect((await ravi.call("get", `${url}/pages/1`).expect(200)).body.text).toBe("Units: 214");
  await ravi.call("get", `${url}/pages/2`).expect(404);

  const file = await ravi.call("get", `${url}/file?download=1`).expect(200);
  const download = await fetch(file.body.url);
  expect(download.headers.get("content-disposition")).toMatch(/^attachment/);
  expect((await download.arrayBuffer()).byteLength).toBe(pdf.length);

  // Nobody else gets in, not even the owner through this door.
  for (const other of [eve, asha]) {
    expect(await listFor(other)).toEqual([]);
    await other.call("get", url).expect(404);
    await other.call("get", `${url}/file`).expect(404);
    await other.call("get", `${url}/pages/1`).expect(404);
    await other.call("post", `${url}/save`).expect(404);
    await other.call("delete", url).expect(404);
  }
});

it("gives no rights over the original", async () => {
  const [asha, ravi] = [await login(), await login()];
  const id = await ready(asha);
  const shareId = await share(asha, id, ravi.email);
  const base = `/api/v1/documents/${id}`;
  await ravi.call("get", base).expect(404);
  await ravi.call("patch", base).send({ title: "x" }).expect(404);
  await ravi.call("delete", base).expect(404);
  await ravi.call("get", `${base}/shares`).expect(404);
  await ravi.call("post", `${base}/shares`).send({ to: "a@example.com" }).expect(404);
  await ravi.call("delete", `${base}/shares/${shareId}`).expect(404);
  await ravi.call("post", "/api/v1/threads").send({ documentId: id }).expect(404);
  expect((await ravi.call("get", "/api/v1/documents")).body.documents).toEqual([]);
});

it("stops when the owner removes access or deletes the document", async () => {
  const [asha, ravi] = [await login(), await login()];
  const [first, second] = [await ready(asha), await ready(asha)];
  const one = await share(asha, first, ravi.email);
  const two = await share(asha, second, ravi.email);

  const shares = await asha.call("get", `/api/v1/documents/${first}/shares`).expect(200);
  expect(shares.body.shares).toMatchObject([
    { id: one, to: { email: ravi.email, username: null } },
  ]);
  await asha.call("delete", `/api/v1/documents/${first}/shares/${one}`).expect(204);
  await ravi.call("get", `/api/v1/shared/${one}`).expect(404);
  await ravi.call("get", `/api/v1/shared/${one}/file`).expect(404);
  await asha.call("delete", `/api/v1/documents/${second}`).expect(204);
  await ravi.call("get", `/api/v1/shared/${two}`).expect(404);
  expect(await listFor(ravi)).toEqual([]);
});

it("saves one independent copy, even after a double click", async () => {
  const [asha, ravi] = [await login(), await login()];
  const id = await ready(asha);
  const shareId = await share(asha, id, ravi.email);
  const save = () => ravi.call("post", `/api/v1/shared/${shareId}/save`);
  const results = await Promise.all([save(), save()]);
  const copyId = results[0].body.documentId as string;
  expect(results[1].body.documentId).toBe(copyId);
  expect((await save().expect(200)).body.documentId).toBe(copyId);
  expect(t.jobs.filter((j) => j.documentId === copyId)).toHaveLength(1);

  await asha.call("delete", `/api/v1/documents/${id}`).expect(204);
  const list = (await ravi.call("get", "/api/v1/documents").expect(200)).body.documents;
  expect(list).toMatchObject([{ id: copyId, title: "Electricity bill", status: "uploaded" }]);
  const file = await ravi.call("get", `/api/v1/documents/${copyId}/file`).expect(200);
  expect((await (await fetch(file.body.url)).arrayBuffer()).byteLength).toBe(pdf.length);
});

it("can be saved again after the copy was deleted", async () => {
  const [asha, ravi] = [await login(), await login()];
  const shareId = await share(asha, await ready(asha), ravi.email);
  const url = `/api/v1/shared/${shareId}`;
  const first = (await ravi.call("post", `${url}/save`).expect(201)).body.documentId;
  await ravi.call("delete", `/api/v1/documents/${first}`).expect(204);
  expect((await ravi.call("get", url).expect(200)).body.savedDocumentId).toBeNull();
  const second = (await ravi.call("post", `${url}/save`).expect(201)).body.documentId;
  expect(second).not.toBe(first);
});

it("works for someone who signs up later, without revealing that they have no account", async () => {
  const asha = await login();
  const email = `${randomUUID()}@example.com`;
  const shareId = await share(asha, await ready(asha), email);
  const newcomer = await login(email);
  expect(await listFor(newcomer)).toMatchObject([{ id: shareId }]);
  // They can also turn it down.
  await newcomer.call("delete", `/api/v1/shared/${shareId}`).expect(204);
  expect(await listFor(newcomer)).toEqual([]);
});

it("refuses wrong, repeated and own addresses, and unread documents", async () => {
  const asha = await login();
  const id = await ready(asha);
  const send = (to: string) => asha.call("post", `/api/v1/documents/${id}/shares`).send({ to });
  await send("not an email").expect(400);
  expect((await send(asha.email).expect(400)).body.error.code).toBe("own_account");
  await send("a@example.com").expect(201);
  await send("A@example.com").expect(409);
  await t.database.db.update(documents).set({ status: "failed" }).where(eq(documents.id, id));
  await send("b@example.com").expect(409);
});

it("forgets an address when its account is deleted", async () => {
  const [asha, ravi] = [await login(), await login()];
  await share(asha, await ready(asha), ravi.email);
  await ravi.call("delete", "/api/v1/account").send({ email: ravi.email }).expect(204);
  const left = eq(documentShares.recipientEmail, ravi.email.toLowerCase());
  expect(await t.database.db.$count(documentShares, left)).toBe(0);
});

it("shares by username without revealing any email address", async () => {
  const [asha, ravi, eve] = [await login(), await login(), await login()];
  const id = await ready(asha);
  const username = await usernameOf(ravi);
  const shareId = await share(asha, id, `@${username.toUpperCase()}`);

  const sent = await asha.call("get", "/api/v1/shared/sent").expect(200);
  expect(sent.body.shares).toMatchObject([
    { id: shareId, documentId: id, title: "Electricity bill", to: { username, email: null } },
  ]);
  const people = await asha.call("get", `/api/v1/documents/${id}/shares`).expect(200);
  expect(JSON.stringify([sent.body, people.body])).not.toContain(ravi.email);
  const received = await ravi.call("get", "/api/v1/shared").expect(200);
  expect(received.body.documents).toMatchObject([{ id: shareId }]);
  expect(JSON.stringify(received.body)).not.toContain(asha.email);
  await ravi.call("get", `/api/v1/shared/${shareId}/file`).expect(200);

  for (const other of [ravi, eve]) {
    expect((await other.call("get", "/api/v1/shared/sent")).body.shares).toEqual([]);
  }
  await eve.call("get", `/api/v1/shared/${shareId}`).expect(404);

  // Access belongs to the account, so whoever takes the old username gets nothing.
  await ravi
    .call("patch", "/api/v1/me")
    .send({ username: `${username}x` })
    .expect(200);
  await eve.call("patch", "/api/v1/me").send({ username }).expect(200);
  expect(await listFor(eve)).toEqual([]);
  expect(await listFor(ravi)).toHaveLength(1);

  const send = (to: string) => asha.call("post", `/api/v1/documents/${id}/shares`).send({ to });
  await send(`${username}x`).expect(409);
  await send(await usernameOf(asha)).expect(400);
  expect((await send("nobody_here").expect(404)).body.error.code).toBe("unknown_username");
});

it("gives everyone a username they can change, but not to one in use", async () => {
  const [asha, ravi] = [await login(), await login()];
  expect(await usernameOf(asha)).toMatch(/^[a-z][a-z0-9_]{2,19}$/);
  const change = (user: User, username: string) =>
    user.call("patch", "/api/v1/me").send({ username });
  expect((await change(asha, " @Asha_1 ").expect(200)).body.username).toBe("asha_1");
  expect(await usernameOf(asha)).toBe("asha_1");
  expect((await change(ravi, "ASHA_1").expect(409)).body.error.code).toBe("username_taken");
  for (const wrong of ["ab", "1abc", "a b c", "ravi@home", "admin", "a".repeat(21)]) {
    await change(ravi, wrong).expect(400);
  }
});
