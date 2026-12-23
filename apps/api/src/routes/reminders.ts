import { schema, type Db } from "@documind/db";
import {
  addDays,
  createReminderSchema,
  dateIn,
  nextDueDate,
  REMINDER_HOUR,
  updateReminderSchema,
  zonedTime,
  type Radar,
} from "@documind/shared";
import { and, desc, eq, lte, ne, sql } from "drizzle-orm";
import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { notFound } from "../errors.ts";
import { listReminders, schedule } from "../reminder-queries.ts";
import { currentUser } from "../session.ts";
import { parseId } from "./helpers.ts";

const { reminders, documents, extractedFields } = schema;

const owned = (id: string, userId: string) =>
  and(eq(reminders.id, id), eq(reminders.userId, userId));

export function radarRoute(db: Db) {
  const router = Router();
  const query = z.object({ days: z.coerce.number().int().min(1).max(730).default(90) });

  router.get("/", async (req, res) => {
    const user = currentUser(res);
    const { days } = query.parse(req.query);
    const today = dateIn(user.timezone);
    const [due, toReview] = await Promise.all([
      listReminders(
        db,
        and(
          eq(reminders.userId, user.id),
          ne(reminders.status, "done"),
          lte(reminders.dueOn, addDays(today, days)),
        ),
      ),
      db
        .select({
          id: documents.id,
          title: documents.title,
          count: sql<number>`count(*)::int`,
        })
        .from(documents)
        .innerJoin(extractedFields, eq(extractedFields.documentId, documents.id))
        .where(
          and(
            eq(documents.userId, user.id),
            eq(documents.status, "ready"),
            eq(extractedFields.status, "suggested"),
          ),
        )
        .groupBy(documents.id)
        .orderBy(desc(documents.createdAt))
        .limit(20),
    ]);
    const body: Radar = { today, reminders: due, toReview };
    res.json(body);
  });
  return router;
}

export function reminderRoutes(db: Db) {
  const router = Router();

  const one = async (id: string, userId: string) => {
    const [reminder] = await listReminders(db, owned(id, userId));
    if (!reminder) throw notFound();
    return reminder;
  };

  router.get("/", async (_req, res) => {
    const reminderList = await listReminders(db, eq(reminders.userId, currentUser(res).id));
    res.json({ reminders: reminderList });
  });

  router.post("/", async (req, res) => {
    const user = currentUser(res);
    const input = createReminderSchema.parse(req.body);
    const id = randomUUID();
    await db.insert(reminders).values({
      id,
      userId: user.id,
      title: input.title,
      recurrence: input.recurrence,
      idempotencyKey: `manual:${id}`,
      ...schedule(input.dueOn, user.timezone),
    });
    res.status(201).json(await one(id, user.id));
  });

  router.patch("/:id", async (req, res) => {
    const user = currentUser(res);
    const id = parseId(req.params.id);
    const input = updateReminderSchema.parse(req.body);
    await db.transaction(async (tx) => {
      const [row] = await tx.select().from(reminders).where(owned(id, user.id)).for("update");
      if (!row) throw notFound();
      const set = (values: Partial<typeof reminders.$inferInsert>) =>
        tx.update(reminders).set(values).where(owned(id, user.id));

      if (input.action === "schedule") {
        const { recurrence = row.recurrence } = input;
        await set({ ...schedule(row.dueOn, user.timezone), recurrence });
      } else if (input.action === "snooze") {
        const day = addDays(dateIn(user.timezone), input.days);
        await set({ status: "snoozed", remindAt: zonedTime(day, REMINDER_HOUR, user.timezone) });
      } else if (input.action === "done") {
        // A repeating reminder moves on to its next date, past today if some were missed.
        let next = nextDueDate(row.dueOn, row.recurrence);
        while (next && next <= dateIn(user.timezone)) next = nextDueDate(next, row.recurrence);
        await set(next ? schedule(next, user.timezone) : { status: "done", remindAt: null });
      } else {
        const { title = row.title, recurrence = row.recurrence, dueOn = row.dueOn } = input;
        const active = row.status !== "suggested" && dueOn !== row.dueOn;
        await set({ title, recurrence, dueOn, ...(active && schedule(dueOn, user.timezone)) });
      }
    });
    res.json(await one(id, user.id));
  });

  router.delete("/:id", async (req, res) => {
    const deleted = await db
      .delete(reminders)
      .where(owned(parseId(req.params.id), currentUser(res).id))
      .returning({ id: reminders.id });
    if (deleted.length === 0) throw notFound();
    res.status(204).end();
  });

  return router;
}
