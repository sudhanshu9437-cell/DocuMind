import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseEnv } from "./env.ts";

export { parseEnv, testInboxUrl, type Env } from "./env.ts";

// Local development reads the root .env. Hosting dashboards set real variables,
// which take priority because loadEnvFile never overwrites existing ones.
const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

export const env = parseEnv(process.env);
