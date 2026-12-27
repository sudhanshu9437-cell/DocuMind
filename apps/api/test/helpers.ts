import { randomUUID } from "node:crypto";
import { createLocalProvider } from "@documind/ai";
import { env } from "@documind/config";
import { createVault } from "@documind/db";
import { createTestDb } from "@documind/db/testing";
import type { DocumentJob } from "@documind/shared";
import { createStorage, storageOptions } from "@documind/storage";
import request from "supertest";
import { createApp, type AppDeps } from "../src/app.ts";
import { createAuth, type AuthDeps } from "../src/auth.ts";

export const WEB = "http://localhost:3000";
export const PASSWORD = "a-good-password";

export async function createTestApp(
  overrides: Partial<Omit<AppDeps, "db" | "auth">> & Partial<Omit<AuthDeps, "db">> = {},
) {
  const database = await createTestDb();
  const codes = new Map<string, string>();
  const errors: unknown[] = [];
  const jobs: DocumentJob[] = [];
  const storage = createStorage(storageOptions(env));
  const ai = createLocalProvider();
  const vault = createVault("test-secret");
  const onError = (error: unknown) => void errors.push(error);
  const auth = createAuth({
    db: database.db,
    secret: "test-secret-that-is-long-enough-123456",
    apiUrl: "http://localhost:4000",
    webOrigin: WEB,
    google: { clientId: "google-id", clientSecret: "google-secret" },
    sendCode: async (email, code) => void codes.set(email, code),
    allowCode: async () => true,
    allowPassword: async () => true,
    onError,
    ...overrides,
  });
  const app = createApp({
    db: database.db,
    auth,
    storage,
    ai,
    vault,
    limits: {
      read: async () => true,
      question: async () => true,
      share: async () => true,
      friend: async () => true,
      people: async () => true,
    },
    enqueue: async (job) => void jobs.push(job),
    webOrigin: WEB,
    trustProxyHops: 1,
    publicConfig: { testInboxUrl: "http://localhost:8025", aiEnabled: false, googleEnabled: true },
    checkDatabase: async () => {},
    checkRedis: async () => {},
    checkStorage: async () => {},
    onError,
    ...overrides,
  });

  const sendCode = (email: string, ip = randomIp()) =>
    request(app)
      .post("/api/auth/email-otp/send-verification-otp")
      .set("Origin", WEB)
      .set("X-Forwarded-For", ip)
      .send({ email, type: "sign-in" });

  const signIn = (email: string, otp: string, extra: object = {}, ip = randomIp()) =>
    request(app)
      .post("/api/auth/sign-in/email-otp")
      .set("Origin", WEB)
      .set("X-Forwarded-For", ip)
      .send({ email, otp, password: PASSWORD, ...extra });

  const passwordLogin = (email: string, password = PASSWORD, ip = randomIp()) =>
    request(app)
      .post("/api/auth/sign-in/email")
      .set("Origin", WEB)
      .set("X-Forwarded-For", ip)
      .send({ email, password });

  /** Logs in a new user and returns a function that makes requests as that user. */
  async function login(email = `${randomUUID()}@example.com`, extra: object = {}) {
    await sendCode(email).expect(200);
    const res = await signIn(email, codes.get(email.toLowerCase())!, extra).expect(200);
    const cookie = (res.get("Set-Cookie") ?? []).map((c) => c.split(";")[0]).join("; ");
    const call = (method: "get" | "post" | "patch" | "delete", path: string) =>
      request(app)[method](path).set("Cookie", cookie).set("Origin", WEB);
    return {
      email,
      cookie,
      id: res.body.user.id as string,
      setCookie: res.get("Set-Cookie"),
      call,
    };
  }

  return {
    app,
    database,
    codes,
    errors,
    jobs,
    storage,
    ai,
    vault,
    sendCode,
    signIn,
    passwordLogin,
    login,
  };
}
export type TestApp = Awaited<ReturnType<typeof createTestApp>>;

export function randomIp() {
  const part = () => 1 + Math.floor(Math.random() * 250);
  return `10.${part()}.${part()}.${part()}`;
}
