import { randomUUID } from "node:crypto";
import { schema } from "@documind/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { wantedNumber } from "../src/id-numbers.ts";
import { createTestApp, type TestApp } from "./helpers.ts";

type User = Awaited<ReturnType<TestApp["login"]>>;
const PAN = { Asha: "ABCPS1234F", Ravi: "XYZPR9876K" };
let t: TestApp;
let user: User;
const documents: Record<string, string> = {};

/** A document as the worker leaves it. */
async function add(owner: User, folder: string, name: string, pan: string | null, last4 = "") {
  const { db } = t.database;
  const { body } = await owner
    .call("post", "/api/v1/folders")
    .send({ name: folder, kind: "person" });
  const id = randomUUID();
  await db.insert(schema.documents).values({
    id,
    userId: owner.id,
    folderId: body.id,
    title: "PAN card",
    docType: "pan_card",
    storageKey: "x",
    mimeType: "image/jpeg",
    sizeBytes: 1,
    pageCount: 1,
    status: "ready",
  });
  const place = { documentId: id, userId: owner.id };
  const masked = `•••• ${pan?.slice(-4) ?? last4}`;
  await db.insert(schema.extractedFields).values([
    { ...place, key: "name", label: "Name", valueType: "text", rawValue: name, normalizedValue: name, confidence: 1 }, // prettier-ignore
    { ...place, key: "pan_number", label: "PAN number", valueType: "id_masked", rawValue: masked, normalizedValue: masked, pageNumber: 1, confidence: 1 }, // prettier-ignore
  ]);
  if (pan) {
    await db.insert(schema.idNumbers).values({
      ...place,
      key: "pan_number",
      kind: "pan",
      pageNumber: 1,
      sealed: t.vault.seal(pan, place),
    });
  }
  return id;
}

beforeAll(async () => {
  t = await createTestApp();
  user = await t.login();
  documents.asha = await add(user, "Me", "Asha Sample", PAN.Asha);
  documents.ravi = await add(user, "Papa", "Ravi Sample", PAN.Ravi);
});
afterAll(() => t.database.drop());

const newChat = async (owner: User) =>
  `/api/v1/threads/${(await owner.call("post", "/api/v1/threads").send({}).expect(201)).body.id}`;
const ask = async (owner: User, chat: string, question: string, extra = {}) =>
  (
    await owner
      .call("post", `${chat}/messages`)
      .send({ question, ...extra })
      .expect(201)
  ).body.messages[1];

describe("asking for an ID number", () => {
  it("gives the full number of the right person, with the document", async () => {
    const chat = await newChat(user);
    const papa = await ask(user, chat, "What is Papa's PAN card number?");
    expect(papa.content).toContain(PAN.Ravi);
    expect(papa.content).not.toContain(PAN.Asha);
    expect(papa.citations).toMatchObject([
      { documentId: documents.ravi, docType: "pan_card", folderName: "Papa", page: 1 },
    ]);
    expect((await ask(user, chat, "And mine?")).content).toContain(PAN.Asha);
    expect((await ask(user, chat, "Give me my PAN number")).content).not.toContain(PAN.Ravi);
    expect((await ask(user, chat, "asha pan number")).content).toContain(PAN.Asha);
    expect((await ask(user, chat, "पैन नंबर बताओ")).content).toContain(PAN.Ravi);
  });

  it("says so when the name is not known, instead of passing it off as theirs", async () => {
    const answer = await ask(user, await newChat(user), "What is Suresh's PAN number?");
    expect(answer.content).toContain("no document for that name");
  });

  it("stores the number only encrypted", async () => {
    const { db } = t.database;
    const saved = JSON.stringify([
      await db.select().from(schema.chatMessages),
      await db.select().from(schema.idNumbers),
      await db.select().from(schema.extractedFields),
    ]);
    expect(saved).toContain("•••• 876K");
    expect(saved).not.toMatch(/ABCPS1234F|XYZPR9876K/);
  });

  it("never gives it to someone else", async () => {
    const other = await t.login();
    const answer = await ask(other, await newChat(other), "What is Papa's PAN number?");
    expect(answer).toMatchObject({ status: "not_found", citations: [] });
  });

  it("explains what to do for documents read before numbers were kept", async () => {
    const other = await t.login();
    await add(other, "Maa", "Sita Sample", null, "111Z");
    const answer = await ask(other, await newChat(other), "Maa's PAN number");
    expect(answer.content).toContain("•••• 111Z");
    expect(answer.content).toContain("Read again");
  });

  it.each([
    ["When does the PAN card expire?", null],
    ["What is the date of birth on Papa's Aadhaar?", null],
    ["What is a PAN card?", null],
    ["How much is the health insurance premium?", null],
    ["show me papa's aadhar card", { kind: "aadhaar", who: ["papa"] }],
    ["my father's PAN number", { kind: "pan", who: ["papa"] }],
    ["health insurance policy number", { kind: "policy", who: ["health", "insurance"] }],
  ])("understands: %s", (question, wanted) => expect(wantedNumber(question, "")).toEqual(wanted));
});

describe("chats", () => {
  it("reports progress while it works", async () => {
    const chat = await newChat(user);
    const res = await user
      .call("post", `${chat}/messages`)
      .set("Accept", "application/x-ndjson")
      .send({ question: "Which papers does Papa have?" })
      .buffer(true)
      .parse((stream, done) => {
        let text = "";
        stream.on("data", (part: Buffer) => (text += part.toString()));
        stream.on("end", () => done(null, text));
      });
    const events = (res.body as string).trim().split("\n").map((line) => JSON.parse(line)); // prettier-ignore
    expect(events.map((e) => e.type)).toEqual(["searching", "reading", "done"]);
    expect(events[2].messages).toHaveLength(2);
  });

  it("answers a greeting, renames a chat and replaces a question", async () => {
    const chat = await newChat(user);
    expect((await ask(user, chat, "Hello!")).content).toContain("Ask me anything");
    await ask(user, chat, "Papa PAN number");
    const list = async () => (await user.call("get", `${chat}/messages`)).body.messages;
    const second = (await list())[2];
    const changed = await ask(user, chat, "my PAN number", { replaces: second.id });
    expect(changed.content).toContain(PAN.Asha);
    expect((await list()).map((m: { content: string }) => m.content)).toEqual([
      "Hello!",
      expect.any(String),
      "my PAN number",
      changed.content,
    ]);
    await user.call("patch", chat).send({ title: "Tax" }).expect(200);
    const other = await t.login();
    await other.call("patch", chat).send({ title: "Mine" }).expect(404);
    await other.call("get", chat).expect(404);
  });

  it("lists chats by their last message, pinned ones first, and searches in messages", async () => {
    const owner = await t.login();
    const list = async (q = "") =>
      (await owner.call("get", `/api/v1/threads?q=${encodeURIComponent(q)}`).expect(200)).body
        .threads as { title: string; preview: string; pinned: boolean }[];
    const titles = async (q?: string) => (await list(q)).map((c) => c.title);
    const first = await newChat(owner);
    const second = await newChat(owner);
    await newChat(owner); // Nothing was asked, so it is not listed.
    await ask(owner, first, "Hello");
    await ask(owner, second, "Where is the 100% form?");
    expect(await titles()).toEqual(["Where is the 100% form?", "Hello"]);
    await ask(owner, first, "Thanks");
    expect(await titles()).toEqual(["Hello", "Where is the 100% form?"]);
    await owner.call("patch", second).send({ pinned: true }).expect(200);
    expect(await list()).toMatchObject([{ pinned: true }, { pinned: false }]);
    expect(await titles("thanks")).toEqual(["Hello"]);
    expect((await list("thanks"))[0]!.preview).toBe("Thanks");
    expect(await titles("%")).toEqual(["Where is the 100% form?"]);
    await owner.call("patch", second).send({}).expect(400);

    const { body } = await owner.call("get", `${second}/messages`);
    await ask(owner, second, "Hi", { replaces: body.messages[0].id });
    expect(await titles()).toEqual(["Hi", "Hello"]);
  });

  it("never previews a full ID number", async () => {
    await ask(user, await newChat(user), "Papa's PAN number");
    const { body } = await user.call("get", "/api/v1/threads").expect(200);
    expect(JSON.stringify(body)).toContain("•••• 876K");
    expect(JSON.stringify(body)).not.toMatch(/ABCPS1234F|XYZPR9876K/);
  });
});

describe("stars, search and folder overview", () => {
  const titles = async (query: string) =>
    (await user.call("get", `/api/v1/documents?${query}`).expect(200)).body.documents.map(
      (d: { id: string }) => d.id,
    );
  it("lists starred documents", async () => {
    const url = `/api/v1/documents/${documents.ravi}`;
    const { body } = await user.call("patch", url).send({ starred: true }).expect(200);
    expect(body.starred).toBe(true);
    expect(await titles("starred=true")).toEqual([documents.ravi]);
  });
  it("searches names, folders, types and facts", async () => {
    expect(await titles("q=papa")).toEqual([documents.ravi]);
    expect(await titles("q=asha%20pan")).toEqual([documents.asha]);
    expect(await titles("q=pan")).toHaveLength(2);
    expect(await titles("q=%25")).toEqual([]);
    expect(await titles("folder=none&q=pan")).toEqual([]);
  });
  it("says what is in each folder", async () => {
    const { body } = await user.call("get", "/api/v1/folders").expect(200);
    expect(body).toMatchObject({ unfiledCount: 0, starredCount: 1 });
    expect(body.folders[0]).toMatchObject({ name: "Me", documentCount: 1, nextDue: null });
    expect(body.folders[0].thumbnails).toHaveLength(1);
  });
});
