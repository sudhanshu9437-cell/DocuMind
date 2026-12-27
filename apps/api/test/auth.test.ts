import { randomUUID } from "node:crypto";
import { env } from "@documind/config";
import { schema } from "@documind/db";
import { eq } from "drizzle-orm";
import { Redis } from "ioredis";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCodeLimit } from "../src/limits.ts";
import { createTestApp, PASSWORD, randomIp, WEB, type TestApp } from "./helpers.ts";

let t: TestApp;
let allow = true;
let allowPassword = true;
let emailWorks = true;
const codes = new Map<string, string>();
beforeAll(async () => {
  t = await createTestApp({
    allowCode: async () => allow,
    allowPassword: async () => allowPassword,
    sendCode: async (email, code) => {
      if (!emailWorks) throw new Error("mail server down");
      codes.set(email, code);
    },
  });
  // login() reads codes from the helper's map.
  t.codes.get = (email) => codes.get(email);
});
afterAll(() => t.database.drop());

describe("sign up with an email code", () => {
  it("creates the user, sets a safe cookie and records the login", async () => {
    const user = await t.login("New.User@example.com");
    const cookie = user.setCookie!.find((c) => c.includes("session_token"))!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);

    const me = await user.call("get", "/api/v1/me").expect(200);
    expect(me.body).toEqual({
      id: user.id,
      username: expect.stringMatching(/^user\d{6}$/),
      email: "new.user@example.com",
      name: "",
      language: "en",
      timezone: "Asia/Kolkata",
    });
    const events = await t.database.db
      .select()
      .from(schema.auditEvents)
      .where(eq(schema.auditEvents.userId, user.id));
    expect(events.map((e) => e.event)).toEqual(["login"]);
  });

  it("logs the same person back into the same account", async () => {
    const first = await t.login("again@example.com");
    const second = await t.login("again@example.com");
    expect(second.id).toBe(first.id);
  });

  it("saves the browser's time zone at signup and ignores a fake one", async () => {
    const dubai = await t.login(undefined, { timezone: "Asia/Dubai" });
    const fake = await t.login(undefined, { timezone: "Mars/Base" });
    expect((await dubai.call("get", "/api/v1/me")).body.timezone).toBe("Asia/Dubai");
    expect((await fake.call("get", "/api/v1/me")).body.timezone).toBe("Asia/Kolkata");
  });

  it("stores codes hashed", async () => {
    await t.sendCode("hash@example.com").expect(200);
    const rows = await t.database.db.select().from(schema.verifications);
    const row = rows.find((r) => r.identifier.includes("hash@example.com"))!;
    expect(row.value).not.toContain(codes.get("hash@example.com"));
  });

  it("refuses a code that was already used", async () => {
    const { email } = await t.login();
    expect((await t.signIn(email, codes.get(email)!)).status).toBe(400);
  });

  it("refuses an expired code", async () => {
    const email = "late@example.com";
    await t.sendCode(email).expect(200);
    await t.database.db.update(schema.verifications).set({ expiresAt: new Date(0) });
    expect((await t.signIn(email, codes.get(email)!)).status).toBe(400);
  });

  it("blocks the right code after 3 wrong guesses", async () => {
    const email = "guess@example.com";
    await t.sendCode(email).expect(200);
    const right = codes.get(email)!;
    const wrong = right === "000000" ? "111111" : "000000";
    for (let i = 0; i < 3; i++) expect((await t.signIn(email, wrong)).status).toBe(400);
    expect((await t.signIn(email, right)).status).toBeGreaterThanOrEqual(400);
  });

  it("ends the session on sign out", async () => {
    const user = await t.login();
    await user.call("post", "/api/auth/sign-out").send({}).expect(200);
    await user.call("get", "/api/v1/me").expect(401);
  });
});

describe("email and password", () => {
  const credentials = async (userId: string) =>
    (
      await t.database.db.select().from(schema.accounts).where(eq(schema.accounts.userId, userId))
    ).filter((a) => a.providerId === "credential");

  it("logs in with the password chosen at sign up, and stores it hashed", async () => {
    const user = await t.login("pw@example.com");
    const res = await t.passwordLogin("PW@example.com").expect(200);
    expect(res.body.user.id).toBe(user.id);
    const [account] = await credentials(user.id);
    expect(account!.password).toBeTruthy();
    expect(account!.password).not.toContain(PASSWORD);
    expect(JSON.stringify(res.body)).not.toContain(account!.password);
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    await t.login("real@example.com");
    const wrong = await t.passwordLogin("real@example.com", "not-the-password");
    const unknown = await t.passwordLogin("ghost@example.com");
    expect(wrong.status).toBe(401);
    expect([unknown.status, unknown.body]).toEqual([wrong.status, wrong.body]);
  });

  it("sets a new password with a code and logs out other devices", async () => {
    const email = "forgot@example.com";
    const old = await t.login(email);
    const fresh = await t.login(email, { password: "another-password" });
    await old.call("get", "/api/v1/me").expect(401);
    await fresh.call("get", "/api/v1/me").expect(200);
    await t.passwordLogin(email).expect(401);
    await t.passwordLogin(email, "another-password").expect(200);
    expect(await credentials(fresh.id)).toHaveLength(1);
  });

  it("does not change the password when the code is wrong", async () => {
    const { email } = await t.login();
    await t.sendCode(email).expect(200);
    const wrong = codes.get(email) === "000000" ? "111111" : "000000";
    await t.signIn(email, wrong, { password: "attacker-password" }).expect(400);
    await t.passwordLogin(email, "attacker-password").expect(401);
    await t.passwordLogin(email).expect(200);
  });

  it.each([undefined, "", "short", "x".repeat(129), 12345678])(
    "refuses the password %j and keeps the code usable",
    async (password) => {
      const email = `${randomUUID()}@example.com`;
      await t.sendCode(email).expect(200);
      await t.signIn(email, codes.get(email)!, { password }).expect(400);
      await t.signIn(email, codes.get(email)!).expect(200);
    },
  );

  it("refuses when there were too many attempts for one email address", async () => {
    const { email } = await t.login();
    allowPassword = false;
    const res = await t.passwordLogin(email);
    allowPassword = true;
    expect(res.status).toBe(429);
  });
});

describe("abuse protection", () => {
  it("tells the user when the email could not be sent", async () => {
    emailWorks = false;
    const res = await t.sendCode("nomail@example.com");
    emailWorks = true;
    expect(res.status).toBe(503);
    expect(res.body.message).toMatch(/could not send/);
    expect(t.errors).toHaveLength(1);
  });

  it("limits requests from one IP even if the client fakes the IP header", async () => {
    const ip = randomIp();
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await t.sendCode(`ip${i}@example.com`, ip).set("X-Client-Ip", randomIp());
      statuses.push(res.status);
    }
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
  });

  it("refuses when an email address has asked for too many codes", async () => {
    allow = false;
    const res = await t.sendCode("flood@example.com");
    allow = true;
    expect(res.status).toBe(429);
    expect(codes.has("flood@example.com")).toBe(false);
  });

  it("counts codes per email in Redis: 5 per 15 minutes", async () => {
    const redis = new Redis(env.REDIS_URL);
    const email = `${randomUUID()}@example.com`;
    const before = new Set(await redis.keys("limit:login-code:*"));
    const limit = createCodeLimit(redis);
    const results: boolean[] = [];
    for (let i = 0; i < 6; i++) results.push(await limit(i % 2 ? email.toUpperCase() : email));
    const keys = (await redis.keys("limit:login-code:*")).filter((k) => !before.has(k));
    const ttl = await redis.ttl(keys[0]!);
    await redis.del(...keys);
    redis.disconnect();
    expect(results).toEqual([true, true, true, true, true, false]);
    expect(keys).toHaveLength(1);
    expect(keys[0]).not.toContain("example.com");
    expect(ttl).toBeGreaterThan(800);
  });

  it("refuses requests from another website", async () => {
    const user = await t.login();
    const res = await request(t.app)
      .post("/api/auth/sign-out")
      .set("Cookie", user.cookie)
      .set("Origin", "https://evil.example")
      .send({});
    expect(res.status).toBe(403);
    await user.call("get", "/api/v1/me").expect(200);
  });

  it.each([
    ["post", "/api/auth/email-otp/request-password-reset"],
    ["post", "/api/auth/email-otp/reset-password"],
    ["post", "/api/auth/update-user"],
    ["post", "/api/auth/delete-user"],
    ["post", "/api/auth/sign-up/email"],
    ["get", "/api/auth/list-sessions"],
    ["post", "/api/auth/sign-in/email-otp/"],
  ] as const)("does not expose %s %s", async (method, path) => {
    const res = await request(t.app)[method](path).set("Origin", WEB).send({});
    expect(res.status).toBe(404);
  });
});

describe("profile", () => {
  it("counts only the user's own things and lists the ways to log in", async () => {
    const user = await t.login();
    const other = await t.login();
    for (const u of [user, other, other]) {
      const name = `Papa ${randomUUID()}`;
      await u.call("post", "/api/v1/folders").send({ name, kind: "person" }).expect(201);
    }
    const res = await user.call("get", "/api/v1/me/profile").expect(200);
    expect(res.body).toEqual({
      memberSince: expect.any(String),
      documents: 0,
      folders: 1,
      reminders: 0,
      friends: 0,
      hasPassword: true,
      hasGoogle: false,
    });
    await request(t.app).get("/api/v1/me/profile").expect(401);
  });

  it("updates name, language and time zone", async () => {
    const user = await t.login();
    const changes = { name: "  Asha ", language: "or", timezone: "Europe/London" };
    await user.call("patch", "/api/v1/me").send(changes).expect(200);
    const me = await user.call("get", "/api/v1/me");
    expect(me.body).toMatchObject({ name: "Asha", language: "or", timezone: "Europe/London" });
  });

  it.each([
    { timezone: "Mars/Base" },
    { timezone: "+05:30" },
    { language: "xx" },
    { email: "other@example.com" },
    { name: "x".repeat(81) },
    {},
  ])("refuses %j", async (body) => {
    const user = await t.login();
    const res = await user.call("patch", "/api/v1/me").send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_input");
  });
});
