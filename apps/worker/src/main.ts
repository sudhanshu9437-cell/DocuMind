import { createAiProvider } from "@documind/ai";
import { env } from "@documind/config";
import { createDb, createVault } from "@documind/db";
import { createEmailProvider } from "@documind/email";
import { documentJobOptions, QUEUES, safeError, type DocumentJob } from "@documind/shared";
import { createStorage, storageOptions } from "@documind/storage";
import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { pino } from "pino";
import { cleanUp, processDocument } from "./process.ts";
import { sendDueReminders } from "./reminders.ts";

const log = pino({ name: "worker" });
const database = createDb(env.DATABASE_URL);
const storage = createStorage(storageOptions(env));
const ai = createAiProvider(env);
const vault = createVault(env.AUTH_SECRET);
const email = createEmailProvider(env);
// BullMQ needs maxRetriesPerRequest: null because it waits on Redis for new jobs.
const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
redis.on("error", (error) => log.warn({ code: error.name }, "Redis is unavailable"));

const queue = new Queue<DocumentJob>(QUEUES.documents, { connection: redis });
const maintenance = new Queue(QUEUES.maintenance, { connection: redis });

const documentWorker = new Worker<DocumentJob>(
  QUEUES.documents,
  (job) =>
    processDocument({ db: database.db, storage, ai, vault }, job.data, {
      number: job.attemptsMade + 1,
      isLast: job.attemptsMade + 1 >= (job.opts.attempts ?? 1),
    }),
  // Reading a long scan can take minutes, so the lock is longer than the default 30 seconds.
  { connection: redis, concurrency: 2, lockDuration: 120_000 },
);

const maintenanceWorker = new Worker(
  QUEUES.maintenance,
  async () => {
    const onError = (error: unknown) => log.error({ error: safeError(error) }, "Reminder failed");
    const sent = await sendDueReminders({
      db: database.db,
      email,
      appName: env.APP_NAME,
      appUrl: env.APP_URL,
      onError,
    });
    if (sent > 0) log.info({ sent }, "Reminders sent");
    await cleanUp({
      db: database.db,
      storage,
      enqueue: async (job) => {
        await queue.add("read", job, documentJobOptions(job));
      },
    });
  },
  { connection: redis },
);

// Before any "await", or the "ready" event can be missed.
for (const worker of [documentWorker, maintenanceWorker]) {
  worker.on("ready", () => log.info(`Waiting for ${worker.name} jobs`));
  worker.on("error", (error) => log.error({ code: error.name }, "Worker error"));
  // Never log job results or document text, only ids.
  worker.on("failed", (job, error) =>
    log.warn({ jobId: job?.id, error: safeError(error) }, "Job failed"),
  );
}

await maintenance.upsertJobScheduler(
  "every-minute",
  { every: 60_000 },
  { opts: { removeOnComplete: true, removeOnFail: true } },
);

async function shutdown() {
  await Promise.all([documentWorker.close(), maintenanceWorker.close()]);
  await Promise.all([queue.close(), maintenance.close(), ai.close(), database.close()]);
  storage.close();
  redis.disconnect();
  process.exit(0);
}
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
