import { schema } from "@documind/db";
import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestApp, randomIp, WEB, type TestApp } from "./helpers.ts";

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.database.drop());
afterEach(() => vi.unstubAllGlobals());

const cookies = (res: request.Response) =>
  (res.get("Set-Cookie") ?? []).map((c) => c.split(";")[0]).join("; ");

const start = (body: object = {}) =>
  request(t.app)
    .post("/api/auth/sign-in/social")
    .set("Origin", WEB)
    .set("X-Forwarded-For", randomIp())
    .send({
      provider: "google",
      callbackURL: `${WEB}/home`,
      errorCallbackURL: `${WEB}/login`,
      ...body,
    });

/** Stands in for Google's token service. */
function fakeGoogle(profile: object) {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: "https://accounts.google.com", aud: "google-id", iat: now, exp: now + 600 };
  const idToken = `${part({ alg: "RS256", kid: "k" })}.${part({ ...claims, ...profile })}.c2ln`;
  vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url !== "https://oauth2.googleapis.com/token") throw new Error(`Unexpected call: ${url}`);
    return Response.json({
      access_token: "secret-access",
      refresh_token: "secret-refresh",
      id_token: idToken,
      expires_in: 3600,
      token_type: "Bearer",
    });
  });
}

/** Goes to Google and back. */
async function google(profile: object, body: object = {}) {
  fakeGoogle(profile);
  const started = await start(body).expect(200);
  const state = new URL(started.body.url).searchParams.get("state")!;
  const res = await request(t.app)
    .get("/api/auth/callback/google")
    .query({ code: "code", state })
    .set("X-Forwarded-For", randomIp())
    .set("Cookie", cookies(started));
  return { location: res.get("Location"), cookie: cookies(res) };
}

const me = (cookie: string) => request(t.app).get("/api/v1/me").set("Cookie", cookie);
const userByEmail = (email: string) =>
  t.database.db.select().from(schema.users).where(eq(schema.users.email, email));

describe("login with Google", () => {
  it("sends the browser to Google and asks only for name and email", async () => {
    const url = new URL((await start().expect(200)).body.url);
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "http://localhost:4000/api/auth/callback/google",
    );
    expect(url.searchParams.get("scope")).toBe("email profile openid");
  });

  it("creates an account with the name and time zone, and keeps no Google tokens", async () => {
    const { location, cookie } = await google(
      { sub: "g-1", email: "Asha@example.com", email_verified: true, name: "Asha" },
      { additionalData: { timezone: "Asia/Dubai" } },
    );
    expect(location).toBe(`${WEB}/home`);
    const res = await me(cookie).expect(200);
    expect(res.body).toMatchObject({
      email: "asha@example.com",
      name: "Asha",
      timezone: "Asia/Dubai",
    });
    const accounts = await t.database.db
      .select()
      .from(schema.accounts)
      .where(eq(schema.accounts.userId, res.body.id));
    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({
      providerId: "google",
      accountId: "g-1",
      accessToken: null,
      refreshToken: null,
      idToken: null,
    });
  });

  it("keeps tokens out of the database on later logins too", async () => {
    const profile = { sub: "g-2", email: "twice@example.com", email_verified: true, name: "T" };
    const first = await me((await google(profile)).cookie).expect(200);
    const second = await me((await google(profile)).cookie).expect(200);
    expect(second.body.id).toBe(first.body.id);
    const rows = await t.database.db.select().from(schema.accounts);
    expect(JSON.stringify(rows)).not.toContain("secret-");
  });

  it("opens the same account as an email code for the same address", async () => {
    const user = await t.login("both@example.com");
    const profile = { sub: "g-3", email: "both@example.com", email_verified: true, name: "B" };
    const res = await me((await google(profile)).cookie).expect(200);
    expect(res.body.id).toBe(user.id);
  });

  it("lets a Google user add a password with an email code", async () => {
    const profile = { sub: "g-4", email: "add@example.com", email_verified: true, name: "A" };
    const first = await me((await google(profile)).cookie).expect(200);
    await t.passwordLogin("add@example.com").expect(401);
    expect((await t.login("add@example.com")).id).toBe(first.body.id);
    await t.passwordLogin("add@example.com").expect(200);
    const again = await me((await google(profile)).cookie).expect(200);
    expect(again.body.id).toBe(first.body.id);
  });

  it("refuses an email address that Google has not verified", async () => {
    const user = await t.login("owner@example.com");
    for (const email of ["owner@example.com", "nobody@example.com"]) {
      const res = await google({ sub: `bad-${email}`, email, email_verified: false, name: "X" });
      expect(res.location).toMatch(/\/login\?error=(account_not_linked|email_not_verified)/);
      await me(res.cookie).expect(401);
    }
    expect(await userByEmail("nobody@example.com")).toHaveLength(0);
    await user.call("get", "/api/v1/me").expect(200);
  });

  it("returns to the login page when the user cancels or the state is wrong", async () => {
    const started = await start().expect(200);
    const state = new URL(started.body.url).searchParams.get("state")!;
    const callback = (query: object, cookie = "") =>
      request(t.app)
        .get("/api/auth/callback/google")
        .query(query)
        .set("X-Forwarded-For", randomIp())
        .set("Cookie", cookie);
    const forged = await callback({ code: "code", state }); // another browser, no cookie
    expect(forged.get("Location")).toMatch(`${WEB}/login?error=`);
    const again = await start().expect(200);
    const cancelled = await callback(
      { error: "access_denied", state: new URL(again.body.url).searchParams.get("state") },
      cookies(again),
    );
    expect(cancelled.get("Location")).toBe(`${WEB}/login?error=access_denied`);
  });

  it("refuses to send the user to another website afterwards", async () => {
    await start({ callbackURL: "https://evil.example/home" }).expect(403);
  });

  it("does not accept an ID token without going through Google", async () => {
    await start({ idToken: { token: "a.b.c" } }).expect(404);
  });

  it("is off when no Google client is set", async () => {
    const off = await createTestApp({ google: undefined });
    const res = await request(off.app)
      .post("/api/auth/sign-in/social")
      .set("Origin", WEB)
      .set("X-Forwarded-For", randomIp())
      .send({ provider: "google", callbackURL: `${WEB}/home` });
    await off.database.drop();
    expect(res.status).toBe(404);
  });
});
