import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

// Next.js only looks for .env inside apps/web, so load the shared root file here.
const envFile = fileURLToPath(new URL("../../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const config: NextConfig = {
  agentRules: false, // do not generate AGENTS.md
  // The browser tests build their own copy, so they do not disturb `pnpm dev`.
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  devIndicators: false, // the badge covered the mobile menu
  experimental: { agentUpgrade: false },
  transpilePackages: ["@documind/config", "@documind/shared"],
};
export default config;
