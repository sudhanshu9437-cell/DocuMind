import { schema, type Db } from "@documind/db";
import { nextReminderAt, type Reminder } from "@documind/shared";
import { asc, eq, type SQL } from "drizzle-orm";

const { reminders, documents, folders } = schema;

export async function listReminders(
  db: Pick<Db, "select">,
  where: SQL | undefined,
): Promise<Reminder[]> {
  const rows = await db
    .select({
      reminder: reminders,
      documentTitle: documents.title,
      folderName: folders.name,
    })
    .from(reminders)
    .leftJoin(documents, eq(documents.id, reminders.documentId))
    .leftJoin(folders, eq(folders.id, documents.folderId))
    .where(where)
    .orderBy(asc(reminders.dueOn), asc(reminders.id))
    .limit(500);
  return rows.map(({ reminder: r, documentTitle, folderName }) => ({
    id: r.id,
    title: r.title,
    dueOn: r.dueOn,
    remindAt: r.remindAt?.toISOString() ?? null,
    recurrence: r.recurrence,
    status: r.status,
    fieldId: r.fieldId,
    document: r.documentId ? { id: r.documentId, title: documentTitle ?? "", folderName } : null,
  }));
}

/** The columns that make a reminder active for a date. */
export const schedule = (dueOn: string, timezone: string) => ({
  status: "scheduled" as const,
  dueOn,
  remindAt: nextReminderAt({ dueOn, timezone }),
});
