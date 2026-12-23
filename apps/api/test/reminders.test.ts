import { addDays, dateIn } from "@documind/shared";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createTestApp, type TestApp } from "./helpers.ts";

let t: TestApp;
let user: Awaited<ReturnType<TestApp["login"]>>;
beforeAll(async () => {
  t = await createTestApp();
  user = await t.login();
});
afterAll(() => t.database.drop());

const today = () => dateIn("Asia/Kolkata");
async function create(title: string, dueOn: string, recurrence = "none") {
  const res = await user
    .call("post", "/api/v1/reminders")
    .send({ title, dueOn, recurrence })
    .expect(201);
  return res.body as { id: string; remindAt: string | null };
}
const patch = (id: string, body: object) =>
  user.call("patch", `/api/v1/reminders/${id}`).send(body);

it("plans reminders and shows only the next 90 days on the radar", async () => {
  const soon = await create("Pay rent", addDays(today(), 40));
  await create("Renew passport", addDays(today(), 400));
  expect(soon.remindAt).toBe(`${addDays(today(), 10)}T03:30:00.000Z`);
  const radar = await user.call("get", "/api/v1/radar").expect(200);
  expect(radar.body.today).toBe(today());
  expect(radar.body.reminders.map((r: { title: string }) => r.title)).toEqual(["Pay rent"]);
});

it("snoozes, finishes and repeats", async () => {
  const once = await create("Once", addDays(today(), 3));
  const snoozed = await patch(once.id, { action: "snooze", days: 2 }).expect(200);
  expect(snoozed.body).toMatchObject({
    status: "snoozed",
    remindAt: `${addDays(today(), 2)}T03:30:00.000Z`,
  });
  const done = await patch(once.id, { action: "done" }).expect(200);
  expect(done.body).toMatchObject({ status: "done", remindAt: null });

  const missed = await create("Premium", "2024-01-31", "quarterly");
  const next = await patch(missed.id, { action: "done" }).expect(200);
  expect(next.body.status).toBe("scheduled");
  expect(next.body.dueOn > today()).toBe(true);
});

it("moves waiting reminders when the time zone changes", async () => {
  const traveller = await t.login();
  const dueOn = addDays(today(), 100);
  const res = await traveller
    .call("post", "/api/v1/reminders")
    .send({ title: "x", dueOn })
    .expect(201);
  expect(res.body.remindAt).toContain("T03:30");
  await traveller.call("patch", "/api/v1/me").send({ timezone: "Asia/Dubai" }).expect(200);
  const list = await traveller.call("get", "/api/v1/reminders").expect(200);
  expect(list.body.reminders[0].remindAt).toContain("T05:00");
});

it("refuses impossible dates and unknown ids", async () => {
  const bad = { title: "x", dueOn: "2027-02-30" };
  await user.call("post", "/api/v1/reminders").send(bad).expect(400);
  await user.call("delete", "/api/v1/reminders/not-an-id").expect(404);
});
