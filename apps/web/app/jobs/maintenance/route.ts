import { onVercel } from "@documind/config/platform";
import { handleSchedule } from "@vercel/schedules";

export const maxDuration = 300;

/** Sends due reminders and cleans up. Only Vercel's scheduler can call this, see vercel.json. */
const run = handleSchedule(async () => {
  const [{ backend, enqueue }, { env }, { safeError }, { cleanUp }, { sendDueReminders }] =
    await Promise.all([
      import("@/server/backend"),
      import("@documind/config"),
      import("@documind/shared"),
      import("@documind/worker/process"),
      import("@documind/worker/reminders"),
    ]);
  const { database, email, storage, log } = backend;
  const sent = await sendDueReminders({
    db: database.db,
    email,
    appName: env.APP_NAME,
    appUrl: env.APP_URL,
    onError: (error) => log.error({ error: safeError(error) }, "Reminder failed"),
  });
  if (sent > 0) log.info({ sent }, "Reminders sent");
  await cleanUp({ db: database.db, storage, enqueue });
});

export const POST = async (request: Request) =>
  onVercel ? run(request) : new Response(null, { status: 404 });
