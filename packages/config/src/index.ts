import { existsSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "./env.ts";

export { parseEnv, testInboxUrl, type Env } from "./env.ts";

// Local development reads the root .env. Hosting dashboards set real variables,
// which take priority because loadEnvFile never overwrites existing ones.
// Not "new URL(...)": the bundler of the website would take the file along.
const envFile = join(import.meta.dirname ?? "", "../../../.env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

export const env = parseEnv(process.env);
