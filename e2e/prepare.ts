import { env } from "@documind/config";
import { createDb } from "@documind/db";
import { createStorage, storageOptions } from "@documind/storage";
import { sql } from "drizzle-orm";

// Creates the database and bucket that only the browser tests use.
const url = new URL(env.DATABASE_URL);
const name = url.pathname.slice(1);
if (name !== "documind_e2e") throw new Error("Run this through `pnpm test:e2e`.");
url.pathname = "/postgres";
const admin = createDb(url.href, { max: 1 });
const found = await admin.db.execute(sql`select 1 from pg_database where datname = ${name}`);
if (found.length === 0) await admin.db.execute(sql`create database ${sql.identifier(name)}`);
await admin.close();

const database = createDb(env.DATABASE_URL, { max: 1 });
await database.migrate();
await database.close();
const storage = createStorage(storageOptions(env));
await storage.setup(env.APP_URL);
storage.close();
