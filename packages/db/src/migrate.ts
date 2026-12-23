import { env } from "@documind/config";
import { createDb } from "./index.ts";

const database = createDb(env.DATABASE_URL, { max: 1 });
try {
  await database.migrate();
  console.log("Database is up to date.");
} finally {
  await database.close();
}
