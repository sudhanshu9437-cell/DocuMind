import { schema, type Db } from "@documind/db";
import { nextReminderAt, updateMeSchema } from "@documind/shared";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { Router } from "express";
import { currentUser } from "../session.ts";

export function meRoutes(db: Db) {
  const router = Router();

  router.get("/", (_req, res) => {
    res.json(currentUser(res));
  });

  router.patch("/", async (req, res) => {
    const user = currentUser(res);
    const changes = updateMeSchema.parse(req.body);
    await db.transaction(async (tx) => {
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
    res.json({ ...user, ...changes });
  });

  return router;
}
