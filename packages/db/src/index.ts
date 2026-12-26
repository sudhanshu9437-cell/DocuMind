import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import * as schema from "./schema.ts";

export { schema };
export { createVault, type Vault } from "./vault.ts";

export function createDb(url: string, options: { max?: number } = {}) {
  const client = postgres(url, { max: options.max ?? 10, connect_timeout: 5, onnotice: () => {} });
  const db = drizzle(client, { schema });
  return {
    db,
    ping: async () => {
      await client`select 1`;
    },
    migrate: () =>
      migrate(db, { migrationsFolder: fileURLToPath(new URL("../migrations", import.meta.url)) }),
    close: () => client.end({ timeout: 5 }),
  };
}
export type Db = ReturnType<typeof createDb>["db"];
