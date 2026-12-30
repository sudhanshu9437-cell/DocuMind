import { createAiProvider } from "@documind/ai";
import { testInboxUrl, type Env } from "@documind/config";
import { createDb, createVault } from "@documind/db";
import { createEmailProvider } from "@documind/email";
import { safeError, type DocumentJob } from "@documind/shared";
import { createStorage, storageOptions } from "@documind/storage";
import { Redis } from "ioredis";
import { pino } from "pino";
import { createApp } from "./app.ts";
import { CODE_MINUTES, createAuth } from "./auth.ts";
import { createCodeLimit, createLimits, createPasswordLimit } from "./limits.ts";

/** Connects the API to everything it needs. Used by server.ts and by the website on Vercel. */
export function createServices(
  env: Env,
  options: { enqueue: (job: DocumentJob) => Promise<void>; database?: { max: number } },
) {
  const log = pino({ name: "api" });
  const database = createDb(env.DATABASE_URL, options.database);
  const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 1 });
  redis.on("error", (error) => log.warn({ code: error.name }, "Redis is unavailable"));

  const email = createEmailProvider(env);
  const storage = createStorage(storageOptions(env));
  const ai = createAiProvider(env);
  const vault = createVault(env.AUTH_SECRET);
  const auth = createAuth({
    db: database.db,
    secret: env.AUTH_SECRET,
    apiUrl: env.API_URL,
    webOrigin: env.APP_URL,
    google: env.GOOGLE_CLIENT_ID
      ? { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET }
      : undefined,
    allowCode: createCodeLimit(redis),
    allowPassword: createPasswordLimit(redis),
    onError: (error) => log.error({ error: safeError(error) }, "Code email failed"),
    sendCode: async (to, code) => {
      await email.send({
        to,
        // The code makes each subject different, so mail apps do not hide it in an older conversation.
        subject: `${code} is your ${env.APP_NAME} code`,
        text: `Your ${env.APP_NAME} code is ${code}\n\nUse it to confirm your email address and set your password. It works once and expires in ${CODE_MINUTES} minutes. Do not share it. If you did not ask for it, you can ignore this email.`,
      });
      // Without the address. It can still end up in spam or bounce back to the sender.
      log.info("Code email accepted by the mail server");
    },
  });

  const app = createApp({
    db: database.db,
    auth,
    storage,
    ai,
    vault,
    limits: createLimits(redis),
    enqueue: options.enqueue,
    trustProxyHops: env.TRUST_PROXY_HOPS,
    publicConfig: {
      testInboxUrl: testInboxUrl(env),
      aiEnabled: env.AI_PROVIDER !== "local",
      googleEnabled: Boolean(env.GOOGLE_CLIENT_ID),
    },
    webOrigin: env.APP_URL,
    checkDatabase: database.ping,
    checkRedis: () => redis.ping(),
    checkStorage: storage.ping,
    onError: (error) => log.error({ error: safeError(error) }, "Unhandled request error"),
  });

  return { app, log, database, redis, email, storage, ai, vault };
}
