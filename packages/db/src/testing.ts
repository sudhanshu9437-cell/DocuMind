import { randomUUID } from "node:crypto";
import { env } from "@documind/config";
import { sql } from "drizzle-orm";
import { createDb } from "./index.ts";

/** Creates a throwaway, fully migrated database so tests never touch development data. */
export async function createTestDb() {
  const name = `documind_test_${randomUUID().replaceAll("-", "")}`;
  const url = new URL(env.DATABASE_URL);
  url.pathname = `/${name}`;

  const admin = createDb(env.DATABASE_URL, { max: 1 });
  await admin.db.execute(sql`create database ${sql.identifier(name)}`);
  const database = createDb(url.href, { max: 3 });
  const drop = async () => {
    await database.close();
    await admin.db.execute(sql`drop database if exists ${sql.identifier(name)} with (force)`);
    await admin.close();
  };
  try {
    await database.migrate();
  } catch (error) {
    await drop();
    throw error;
  }
  return { ...database, drop };
}
