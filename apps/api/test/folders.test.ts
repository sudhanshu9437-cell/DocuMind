import { randomUUID } from "node:crypto";
import { schema } from "@documind/db";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, type TestApp } from "./helpers.ts";

type User = Awaited<ReturnType<TestApp["login"]>>;
let t: TestApp;
let asha: User;
let ravi: User;
beforeAll(async () => {
  t = await createTestApp();
  asha = await t.login();
  ravi = await t.login();
});
afterAll(() => t.database.drop());

const create = (user: User, name: string, kind = "person") =>
  user.call("post", "/api/v1/folders").send({ name, kind });
const names = async (user: User) =>
  (await user.call("get", "/api/v1/folders").expect(200)).body.folders.map(
    (f: { name: string }) => f.name,
  );

describe("access control", () => {
  it.each([
    ["get", "/api/v1/me"],
    ["patch", "/api/v1/me"],
    ["get", "/api/v1/folders"],
    ["post", "/api/v1/folders"],
    ["patch", `/api/v1/folders/${randomUUID()}`],
    ["delete", `/api/v1/folders/${randomUUID()}`],
  ] as const)("requires login for %s %s", async (method, path) => {
    const res = await request(t.app)[method](path).send({});
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("unauthorized");
  });

  it("refuses a forged session cookie", async () => {
    const forged = asha.cookie.replace(/=.{8}/, "=AAAAAAAA");
    await request(t.app).get("/api/v1/me").set("Cookie", forged).expect(401);
  });

  it("never shows, changes or deletes another user's folder", async () => {
    const { body: folder } = await create(asha, "Private").expect(201);
    const path = `/api/v1/folders/${folder.id}`;

    expect(await names(ravi)).not.toContain("Private");
    const change = await ravi.call("patch", path).send({ name: "Stolen" });
    const remove = await ravi.call("delete", path);
    const missing = await ravi.call("delete", `/api/v1/folders/${randomUUID()}`);
    expect([change.status, remove.status]).toEqual([404, 404]);
    // Same answer as for a folder that does not exist.
    expect(remove.body).toEqual(missing.body);
    expect(await names(asha)).toContain("Private");
  });

  it("ignores attempts to create a folder for someone else", async () => {
    const res = await ravi
      .call("post", "/api/v1/folders")
      .send({ name: "Planted", kind: "person", userId: asha.id });
    expect(res.status).toBe(400);
    expect(await names(asha)).not.toContain("Planted");
  });
});

describe("folders", () => {
  it("creates, renames and deletes", async () => {
    const user = await t.login();
    const { body: car } = await create(user, "  Car ", "asset").expect(201);
    expect(car).toMatchObject({ name: "Car", kind: "asset" });
    expect(car).not.toHaveProperty("userId");

    await user.call("patch", `/api/v1/folders/${car.id}`).send({ name: "Bike" }).expect(200);
    expect(await names(user)).toEqual(["Bike"]);
    await user.call("delete", `/api/v1/folders/${car.id}`).expect(204);
    expect(await names(user)).toEqual([]);
  });

  it("refuses duplicate names for one user but not across users", async () => {
    await create(asha, "Papa").expect(201);
    const { body: other } = await create(asha, "Maa").expect(201);
    const duplicate = await create(asha, "papa");
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("folder_name_taken");
    await asha.call("patch", `/api/v1/folders/${other.id}`).send({ name: "PAPA" }).expect(409);
    await create(ravi, "Papa").expect(201);
  });

  it.each([
    { name: "   ", kind: "person" },
    { name: "x".repeat(61), kind: "person" },
    { name: "A" },
  ])("refuses invalid input %#", async (body) => {
    const res = await asha.call("post", "/api/v1/folders").send(body);
    expect(res.status).toBe(400);
  });

  it("answers 404 for a malformed id", async () => {
    await asha.call("delete", "/api/v1/folders/1' or '1'='1").expect(404);
  });

  it("stops at 100 folders", async () => {
    const user = await t.login();
    const rows = Array.from({ length: 100 }, (_, i) => ({
      userId: user.id,
      name: `F${i}`,
      kind: "general" as const,
    }));
    await t.database.db.insert(schema.folders).values(rows);
    const res = await create(user, "One more");
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("folder_limit");
  });
});
