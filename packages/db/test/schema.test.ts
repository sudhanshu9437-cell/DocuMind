import { sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { schema } from "../src/index.ts";
import { createTestDb } from "../src/testing.ts";

let test: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => {
  test = await createTestDb();
});
afterAll(() => test.drop());

it("has pgvector enabled by the migrations", async () => {
  const rows = await test.db.execute<{ distance: number }>(
    sql`select '[1,0]'::vector <-> '[1,3]'::vector as distance`,
  );
  expect(rows[0]?.distance).toBe(3);
});

it("deletes a user's folders, sessions and audit events with the user", async () => {
  const [user] = await test.db
    .insert(schema.users)
    .values({ name: "", email: "a@example.com" })
    .returning();
  const userId = user!.id;
  await test.db.insert(schema.folders).values({ userId, name: "Papa", kind: "person" });
  await test.db.insert(schema.auditEvents).values({ userId, event: "login" });
  await test.db.insert(schema.sessions).values({ userId, token: "t", expiresAt: new Date() });

  await test.db.delete(schema.users);
  expect(await test.db.$count(schema.folders)).toBe(0);
  expect(await test.db.$count(schema.auditEvents)).toBe(0);
  expect(await test.db.$count(schema.sessions)).toBe(0);
});
