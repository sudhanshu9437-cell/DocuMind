import { schema, type Db } from "@documind/db";
import { nextReminderAt, updateMeSchema, type Profile } from "@documind/shared";
import { and, eq, inArray, isNotNull, ne } from "drizzle-orm";
import { Router } from "express";
import { HttpError, notFound } from "../errors.ts";
import { currentUser } from "../session.ts";
import { isDuplicate } from "./helpers.ts";

export function meRoutes(db: Db) {
  const router = Router();

  router.get("/", (_req, res) => {
    res.json(currentUser(res));
  });

  router.get("/profile", async (_req, res) => {
    const { id } = currentUser(res);
    const { users, accounts, documents, folders, reminders } = schema;
    const [[user], logins, documentCount, folderCount, reminderCount] = await Promise.all([
      db.select({ createdAt: users.createdAt }).from(users).where(eq(users.id, id)),
      db.select({ provider: accounts.providerId }).from(accounts).where(eq(accounts.userId, id)),
      db.$count(documents, and(eq(documents.userId, id), ne(documents.status, "pending_upload"))),
      db.$count(folders, eq(folders.userId, id)),
      db.$count(
        reminders,
        and(eq(reminders.userId, id), inArray(reminders.status, ["scheduled", "sent", "snoozed"])),
      ),
    ]);
    if (!user) throw notFound();
    const body: Profile = {
      memberSince: user.createdAt.toISOString(),
      documents: documentCount,
      folders: folderCount,
      reminders: reminderCount,
      hasPassword: logins.some((l) => l.provider === "credential"),
      hasGoogle: logins.some((l) => l.provider === "google"),
    };
    res.json(body);
  });

  router.patch("/", async (req, res) => {
    const user = currentUser(res);
    const changes = updateMeSchema.parse(req.body);
    const save = db.transaction(async (tx) => {
      await tx
        .update(schema.users)
        .set({ ...changes, updatedAt: new Date() })
        .where(eq(schema.users.id, user.id));
      const { timezone } = changes;
      if (!timezone || timezone === user.timezone) return;
      // 09:00 is now a different moment, so plan the waiting reminders again.
      const waiting = await tx
        .select()
        .from(schema.reminders)
        .where(
          and(
            eq(schema.reminders.userId, user.id),
            inArray(schema.reminders.status, ["scheduled", "sent"]),
            isNotNull(schema.reminders.remindAt),
          ),
        );
      for (const { id, dueOn, status } of waiting) {
        const alreadySent = status === "sent";
        await tx
          .update(schema.reminders)
          .set({ remindAt: nextReminderAt({ dueOn, timezone, alreadySent }) })
          .where(eq(schema.reminders.id, id));
      }
    });
    await save.catch((error: unknown) => {
      if (!isDuplicate(error)) throw error;
      throw new HttpError(409, "username_taken", "This username is taken. Try another one.");
    });
    res.json({ ...user, ...changes });
  });

  return router;
}
