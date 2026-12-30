import { createServices } from "@documind/api/services";
import { env } from "@documind/config";
import type { DocumentJob } from "@documind/shared";
import { send } from "@vercel/queue";

/** Must match the topic in vercel.json. */
const TOPIC = "documents";

export const enqueue = async (job: DocumentJob) => {
  await send(TOPIC, job);
};

// Vercel runs several copies of a function, so each one keeps only a few connections.
export const backend = createServices(env, { enqueue, database: { max: 3 } });
