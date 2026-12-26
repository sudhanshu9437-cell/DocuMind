import { createAiProvider } from "@documind/ai";
import { env, testInboxUrl } from "@documind/config";
import { createDb, createVault } from "@documind/db";
import { createEmailProvider } from "@documind/email";
import { documentJobOptions, QUEUES, safeError, type DocumentJob } from "@documind/shared";
import { createStorage, storageOptions } from "@documind/storage";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { pino } from "pino";
import { createApp } from "./app.ts";
import { CODE_MINUTES, createAuth } from "./auth.ts";
import { createCodeLimit, createLimits, createPasswordLimit } from "./limits.ts";

const log = pino({ name: "api" });
const database = createDb(env.DATABASE_URL);
const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 1 });
redis.on("error", (error) => log.warn({ code: error.name }, "Redis is unavailable"));

const email = createEmailProvider(env);
const storage = createStorage(storageOptions(env));
const ai = createAiProvider(env);
// Fails fast when Redis is down. The worker then finds the waiting document by itself.
const queueRedis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 1, enableOfflineQueue: false });
queueRedis.on("error", () => {}); // reported by the other connection
const queue = new Queue<DocumentJob>(QUEUES.documents, { connection: queueRedis });
queue.on("error", () => {});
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
  vault: createVault(env.AUTH_SECRET),
  limits: createLimits(redis),
  enqueue: async (job) => {
    await queue.add("read", job, documentJobOptions(job));
  },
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

const server = app.listen(env.API_PORT, (error) => {
  if (error) {
    log.error({ error: safeError(error) }, "API could not start");
    process.exit(1);
  }
  log.info(`API listening on ${env.API_URL}`);
});

function shutdown() {
  server.close(async () => {
    await Promise.all([queue.close(), ai.close()]);
    storage.close();
    queueRedis.disconnect();
    redis.disconnect();
    await database.close();
    process.exit(0);
  });
}
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
