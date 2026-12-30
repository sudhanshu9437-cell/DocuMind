import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

// Next.js only looks for .env inside apps/web, so load the shared root file here.
const envFile = fileURLToPath(new URL("../../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

// On Vercel the API is on another domain, where the login cookie would not work. Passing API
// requests on from here lets the browser see one address only. Not set locally.
const apiProxy = process.env.API_PROXY_URL;

const config: NextConfig = {
  agentRules: false, // do not generate AGENTS.md
  // The browser tests build their own copy, so they do not disturb `pnpm dev`.
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  devIndicators: false, // the badge covered the mobile menu
  experimental: { agentUpgrade: false },
  transpilePackages: ["@documind/config", "@documind/shared"],
  rewrites: async () =>
    apiProxy ? [{ source: "/api/:path*", destination: `${apiProxy}/api/:path*` }] : [],
};
export default config;
