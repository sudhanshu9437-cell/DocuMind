import { randomUUID } from "node:crypto";
import { schema } from "@documind/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createTestApp, type TestApp } from "./helpers.ts";

type User = Awaited<ReturnType<TestApp["login"]>>;

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  t.storage.close();
  await t.database.drop();
});

async function person(name: string, username = `u${randomUUID().slice(0, 8)}`) {
  const user = await t.login();
  await user.call("patch", "/api/v1/me").send({ name, username }).expect(200);
  return { ...user, name, username };
}
const search = async (user: User, q: string) =>
  (await user.call("get", `/api/v1/friends/search?q=${encodeURIComponent(q)}`).expect(200)).body
    .people as { id: string; isFriend: boolean }[];
const friends = async (user: User) =>
  (await user.call("get", "/api/v1/friends").expect(200)).body.friends as { id: string }[];
const notices = async (user: User) =>
  (await user.call("get", "/api/v1/me/notices").expect(200)).body as {
    newDocuments: number;
    addedBy: { id: string }[];
  };
const add = (user: User, id: string) => user.call("post", "/api/v1/friends").send({ id });

it("finds people by name or username, best match first, and never by email address", async () => {
  const me = await person("Zoya Searcher");
  const exact = await person("Someone Else", "meera");
  const start = await person("Meera Nair");
  const inside = await person("Asha Meeran");
  expect((await search(me, " @MEERA ")).map((p) => p.id)).toEqual([exact.id, start.id, inside.id]);
  expect((await search(me, "Meera Nair")).map((p) => p.id)).toEqual([start.id]);
  expect(await search(me, "Zoya")).toEqual([]); // not themselves
  expect(await search(me, exact.email.slice(0, 20))).toEqual([]);
  expect(await search(me, "%%")).toEqual([]); // taken literally
  expect(JSON.stringify(await search(me, "meera"))).not.toContain("@example.com");
  await me.call("get", "/api/v1/friends/search?q=@m").expect(400);
  await me.call("get", "/api/v1/friends/search").expect(400);
});

it("asks the other person, who can add back", async () => {
  const [asha, ravi] = [await person("Asha"), await person("Ravi")];
  await add(asha, ravi.id).expect(201);
  await add(asha, ravi.id).expect(201); // twice changes nothing
  expect(await friends(asha)).toEqual([{ id: ravi.id, name: "Ravi", username: ravi.username }]);
  expect(await friends(ravi)).toEqual([]);
  expect(await search(asha, ravi.username)).toMatchObject([{ isFriend: true }]);
  expect(await search(ravi, asha.username)).toMatchObject([{ isFriend: false }]);
  expect((await asha.call("get", "/api/v1/me/profile")).body.friends).toBe(1);
  expect((await notices(ravi)).addedBy).toEqual([
    { id: asha.id, name: "Asha", username: asha.username },
  ]);

  await add(ravi, asha.id).expect(201);
  expect(await friends(ravi)).toMatchObject([{ id: asha.id }]);
  expect((await notices(ravi)).addedBy).toEqual([]);
  expect((await notices(asha)).addedBy).toEqual([]); // they asked first, so nothing to answer

  // Removing concerns only the own list and does not bring the question back.
  await asha.call("delete", `/api/v1/friends/${ravi.id}`).expect(204);
  await asha.call("delete", `/api/v1/friends/${ravi.id}`).expect(404);
  expect(await friends(asha)).toEqual([]);
  expect(await friends(ravi)).toHaveLength(1);
  expect((await notices(asha)).addedBy).toEqual([]);
});

it("lets the other person skip, also when they are asked by several people", async () => {
  const [asha, eve, ravi] = [await person("Asha"), await person("Eve"), await person("Ravi")];
  await add(asha, ravi.id).expect(201);
  await add(eve, ravi.id).expect(201);
  await ravi.call("post", `/api/v1/friends/${asha.id}/skip`).expect(204);
  expect((await notices(ravi)).addedBy).toMatchObject([{ id: eve.id }]);
  expect(await friends(ravi)).toEqual([]);
  expect(await friends(asha)).toHaveLength(1);
  // Nobody can answer for someone else.
  await asha.call("post", `/api/v1/friends/${eve.id}/skip`).expect(204);
  expect((await notices(ravi)).addedBy).toHaveLength(1);
});

it("refuses oneself and unknown people, and forgets deleted accounts", async () => {
  const [asha, ravi] = [await person("Asha"), await person("Ravi")];
  await add(asha, asha.id).expect(400);
  await add(asha, randomUUID()).expect(404);
  await add(asha, "nope").expect(400);
  await add(asha, ravi.id).expect(201);
  await ravi.call("delete", "/api/v1/account").send({ email: ravi.email }).expect(204);
  expect(await friends(asha)).toEqual([]);
});

it("counts a received document as new until it is opened", async () => {
  const [asha, ravi] = [await person("Asha"), await person("Ravi")];
  const { documents, documentShares } = schema;
  const send = async (to: string) => {
    const id = randomUUID();
    await t.database.db.insert(documents).values({
      id,
      userId: asha.id,
      title: "Bill",
      storageKey: `users/${asha.id}/docs/${id}/original.pdf`,
      mimeType: "application/pdf",
      sizeBytes: 1,
      status: "ready",
    });
    const res = await asha.call("post", `/api/v1/documents/${id}/shares`).send({ to });
    expect(res.status).toBe(201);
    return res.body.id as string;
  };
  const [one, two] = [await send(ravi.username), await send(ravi.email)];
  expect((await notices(ravi)).newDocuments).toBe(2);
  expect((await notices(asha)).newDocuments).toBe(0);
  // Looking at the list is not enough.
  const list = await ravi.call("get", "/api/v1/shared").expect(200);
  expect(list.body.documents.map((d: { seen: boolean }) => d.seen)).toEqual([false, false]);
  await asha.call("get", `/api/v1/shared/${one}`).expect(404);
  expect((await notices(ravi)).newDocuments).toBe(2);

  await ravi.call("get", `/api/v1/shared/${one}`).expect(200);
  expect((await notices(ravi)).newDocuments).toBe(1);
  const [row] = await t.database.db.select().from(documentShares).where(eq(documentShares.id, one));
  await ravi.call("get", `/api/v1/shared/${one}`).expect(200);
  const [again] = await t.database.db
    .select()
    .from(documentShares)
    .where(eq(documentShares.id, one));
  expect(again!.seenAt).toEqual(row!.seenAt);
  // Turning one down without opening it also clears it.
  await ravi.call("delete", `/api/v1/shared/${two}`).expect(204);
  expect((await notices(ravi)).newDocuments).toBe(0);
});
