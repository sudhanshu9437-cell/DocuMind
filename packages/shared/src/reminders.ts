import { z } from "zod";
import { addDays, addMonths, dateIn, isIsoDate, zonedTime } from "./dates.ts";

/** Reminders go out this many days before the date, at 09:00 in the user's time zone. */
export const REMINDER_DAYS = [30, 7, 1];
export const REMINDER_HOUR = 9;

export const recurrenceSchema = z.enum(["none", "monthly", "quarterly", "half_yearly", "yearly"]);
export type Recurrence = z.infer<typeof recurrenceSchema>;
export const RECURRENCE_LABELS: Record<Recurrence, string> = {
  none: "Does not repeat",
  monthly: "Every month",
  quarterly: "Every 3 months",
  half_yearly: "Every 6 months",
  yearly: "Every year",
};
const RECURRENCE_MONTHS = { none: 0, monthly: 1, quarterly: 3, half_yearly: 6, yearly: 12 };

export const nextDueDate = (dueOn: string, recurrence: Recurrence) =>
  recurrence === "none" ? null : addMonths(dueOn, RECURRENCE_MONTHS[recurrence]);

/**
 * When the next email should go out, or null if there is nothing left to send.
 * If every planned day has passed but the date itself has not, one reminder goes out now.
 */
export function nextReminderAt(input: {
  dueOn: string;
  timezone: string;
  now?: Date;
  /** True when a reminder for this due date was already sent. */
  alreadySent?: boolean;
}): Date | null {
  const now = input.now ?? new Date();
  for (const days of REMINDER_DAYS) {
    const at = zonedTime(addDays(input.dueOn, -days), REMINDER_HOUR, input.timezone);
    if (at > now) return at;
  }
  const stillAhead = input.dueOn >= dateIn(input.timezone, now);
  return stillAhead && !input.alreadySent ? now : null;
}

const isoDate = z.string().refine(isIsoDate, "Choose a valid date.");
const title = z.string().trim().min(1, "Enter a title.").max(120);

export const reminderStatusSchema = z.enum(["suggested", "scheduled", "sent", "snoozed", "done"]);
export const reminderSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  dueOn: z.string(),
  remindAt: z.iso.datetime().nullable(),
  recurrence: recurrenceSchema,
  status: reminderStatusSchema,
  fieldId: z.uuid().nullable(),
  document: z
    .object({ id: z.uuid(), title: z.string(), folderName: z.string().nullable() })
    .nullable(),
});
export type Reminder = z.infer<typeof reminderSchema>;
export const reminderListSchema = z.object({ reminders: z.array(reminderSchema) });

export const createReminderSchema = z.strictObject({
  title,
  dueOn: isoDate,
  recurrence: recurrenceSchema.default("none"),
});
export type CreateReminder = z.input<typeof createReminderSchema>;

export const updateReminderSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("schedule"), recurrence: recurrenceSchema.optional() }),
  z.strictObject({ action: z.literal("snooze"), days: z.number().int().min(1).max(60) }),
  z.strictObject({ action: z.literal("done") }),
  z.strictObject({
    action: z.literal("edit"),
    title: title.optional(),
    dueOn: isoDate.optional(),
    recurrence: recurrenceSchema.optional(),
  }),
]);
export type UpdateReminder = z.infer<typeof updateReminderSchema>;

export const radarSchema = z.object({
  today: z.string(),
  reminders: z.array(reminderSchema),
  toReview: z.array(z.object({ id: z.uuid(), title: z.string(), count: z.number() })),
});
export type Radar = z.infer<typeof radarSchema>;
