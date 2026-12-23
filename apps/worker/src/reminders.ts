import { schema, type Db } from "@documind/db";
import type { EmailProvider } from "@documind/email";
import { dateIn, daysBetween, formatDate, nextReminderAt } from "@documind/shared";
import { and, eq, inArray, isNull, lt, lte, sql } from "drizzle-orm";

const { reminders, reminderDeliveries, users, documents } = schema;

/** A claim older than this belongs to a worker that crashed before finishing. */
const CLAIM_MINUTES = 10;

/**
 * Sends every reminder that is due. The delivery row is claimed before sending, so two
 * workers, or two runs, can never send the same reminder on the same day.
 */
export async function sendDueReminders(deps: {
  db: Db;
  email: EmailProvider;
  appName: string;
  appUrl: string;
  now?: Date;
  onError: (error: unknown) => void;
}): Promise<number> {
  const { db } = deps;
  const now = deps.now ?? new Date();
  const due = await db
    .select({
      reminder: reminders,
      email: users.email,
      timezone: users.timezone,
      documentTitle: documents.title,
    })
    .from(reminders)
    .innerJoin(users, eq(users.id, reminders.userId))
    .leftJoin(documents, eq(documents.id, reminders.documentId))
    .where(
      and(
        inArray(reminders.status, ["scheduled", "sent", "snoozed"]),
        lte(reminders.remindAt, now),
      ),
    )
    .orderBy(reminders.remindAt)
    .limit(200);

  let sent = 0;
  for (const { reminder, email, timezone, documentTitle } of due) {
    try {
      const today = dateIn(timezone, now);
      const delivery = { reminderId: reminder.id, dueOn: reminder.dueOn, day: today };
      if (await claim(db, delivery, now)) {
        try {
          await deps.email.send({
            to: email,
            idempotencyKey: `${reminder.id}/${reminder.dueOn}/${today}`,
            ...message(deps, { ...reminder, documentTitle, today }),
          });
        } catch (error) {
          // Give the claim back so the next run tries again.
          await db.delete(reminderDeliveries).where(sameDelivery(delivery));
          throw error;
        }
        await db.update(reminderDeliveries).set({ sentAt: now }).where(sameDelivery(delivery));
        sent++;
      } else if (!(await wasSent(db, delivery))) {
        continue; // Another worker is sending it right now.
      }
      await db
        .update(reminders)
        .set({
          status: "sent",
          remindAt: nextReminderAt({ dueOn: reminder.dueOn, timezone, now, alreadySent: true }),
        })
        // Skips the update if the user changed the reminder in the meantime.
        .where(and(eq(reminders.id, reminder.id), eq(reminders.remindAt, reminder.remindAt!)));
    } catch (error) {
      deps.onError(error);
    }
  }
  return sent;
}

interface Delivery {
  reminderId: string;
  dueOn: string;
  day: string;
}
const sameDelivery = (d: Delivery) =>
  and(
    eq(reminderDeliveries.reminderId, d.reminderId),
    eq(reminderDeliveries.dueOn, d.dueOn),
    eq(reminderDeliveries.day, d.day),
  );

async function claim(db: Db, delivery: Delivery, now: Date): Promise<boolean> {
  const claimed = await db
    .insert(reminderDeliveries)
    .values({ ...delivery, claimedAt: now })
    .onConflictDoUpdate({
      target: [reminderDeliveries.reminderId, reminderDeliveries.dueOn, reminderDeliveries.day],
      set: { claimedAt: now },
      setWhere: and(
        isNull(reminderDeliveries.sentAt),
        lt(reminderDeliveries.claimedAt, new Date(now.getTime() - CLAIM_MINUTES * 60_000)),
      ),
    })
    .returning({ day: reminderDeliveries.day });
  return claimed.length > 0;
}

const wasSent = async (db: Db, delivery: Delivery) =>
  (await db.$count(
    reminderDeliveries,
    and(sameDelivery(delivery), sql`${reminderDeliveries.sentAt} is not null`),
  )) > 0;

function message(
  app: { appName: string; appUrl: string },
  r: {
    title: string;
    dueOn: string;
    today: string;
    documentId: string | null;
    documentTitle: string | null;
  },
) {
  const days = daysBetween(r.today, r.dueOn);
  const when =
    days < 0
      ? `was due on ${formatDate(r.dueOn)}`
      : days === 0
        ? "is due today"
        : days === 1
          ? "is due tomorrow"
          : `is due in ${days} days`;
  // A document title could contain line breaks, which do not belong in a subject.
  const title = r.title.replace(/\s+/g, " ");
  return {
    subject: `${title}: ${days < 0 ? "overdue" : when.replace("is ", "")}`,
    text: [
      `${title} ${when}.`,
      `Date: ${formatDate(r.dueOn)}`,
      ...(r.documentTitle ? [`Document: ${r.documentTitle}`] : []),
      "",
      `Open ${app.appName}: ${app.appUrl}${r.documentId ? `/documents/${r.documentId}` : "/home"}`,
      "",
      "Mark it as done in the app to stop these reminders.",
    ].join("\n"),
  };
}
