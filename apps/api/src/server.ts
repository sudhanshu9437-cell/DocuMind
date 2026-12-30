import { env } from "@documind/config";
import { documentJobOptions, QUEUES, safeError, type DocumentJob } from "@documind/shared";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { createServices } from "./services.ts";

// Fails fast when Redis is down. The worker then finds the waiting document by itself.
const queueRedis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 1, enableOfflineQueue: false });
queueRedis.on("error", () => {}); // reported by the other connection
const queue = new Queue<DocumentJob>(QUEUES.documents, { connection: queueRedis });
queue.on("error", () => {});

const { app, log, database, redis, storage, ai } = createServices(env, {
  enqueue: async (job) => {
    await queue.add("read", job, documentJobOptions(job));
  },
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
