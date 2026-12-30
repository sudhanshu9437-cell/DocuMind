import { onVercel } from "@documind/config/platform";
import type { DocumentJob } from "@documind/shared";
import { handleCallback } from "@vercel/queue";

export const maxDuration = 300;

/** As many as the worker, see documentJobOptions. */
const MAX_ATTEMPTS = 3;

/** Reads one document. Only Vercel Queues can call this, see vercel.json. */
const read = handleCallback<DocumentJob>(
  async (job, { deliveryCount }) => {
    const [{ backend }, { processDocument }] = await Promise.all([
      import("@/server/backend"),
      import("@documind/worker/process"),
    ]);
    const { database, storage, ai, vault } = backend;
    await processDocument({ db: database.db, storage, ai, vault }, job, {
      number: deliveryCount,
      isLast: deliveryCount >= MAX_ATTEMPTS,
    });
  },
  {
    retry: (_error, { deliveryCount }) =>
      deliveryCount >= MAX_ATTEMPTS
        ? { acknowledge: true }
        : { afterSeconds: 10 * 2 ** (deliveryCount - 1) },
  },
);

export const POST = async (request: Request) =>
  onVercel ? read(request) : new Response(null, { status: 404 });
