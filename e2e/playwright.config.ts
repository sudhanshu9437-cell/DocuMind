import { defineConfig, devices } from "@playwright/test";

const ci = Boolean(process.env.CI);

// The tests run their own copy of the app with its own ports, database, bucket and queue.
// These values win over .env, so your data and your AI quota are never touched.
const WEB = "http://localhost:3100";
const API = "http://localhost:4100";
Object.assign(process.env, {
  APP_URL: WEB,
  API_URL: API,
  API_PORT: "4100",
  NEXT_PUBLIC_API_URL: API,
  NEXT_DIST_DIR: ".next/e2e",
  DATABASE_URL: "postgres://dev:dev@localhost:5432/documind_e2e",
  REDIS_URL: "redis://localhost:6379/1",
  S3_ENDPOINT: "http://localhost:8333",
  S3_BUCKET: "documind-e2e",
  S3_ACCESS_KEY_ID: "documind-dev",
  S3_SECRET_ACCESS_KEY: "documind-dev-secret",
  EMAIL_PROVIDER: "smtp",
  SMTP_HOST: "localhost",
  SMTP_PORT: "1025",
  SMTP_USER: "",
  SMTP_PASSWORD: "",
  // Made up: the test stops before Google's page.
  GOOGLE_CLIENT_ID: "e2e-google-client",
  GOOGLE_CLIENT_SECRET: "e2e-google-secret",
  // E2E_AI=gemini also runs the tests that need a real AI service. This uses your key.
  AI_PROVIDER: process.env.E2E_AI ?? "local",
});

const start = (app: string) => `pnpm --filter @documind/${app} start`;

export default defineConfig({
  testDir: "./tests",
  timeout: 45_000,
  forbidOnly: ci,
  use: {
    ...devices["Pixel 7"], // mobile first
    // Uses the installed Edge locally, so no browser download is needed.
    ...(ci ? {} : { channel: "msedge" }),
    baseURL: WEB,
    timezoneId: "Asia/Dubai",
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: `pnpm --filter @documind/e2e prepare-stack && ${start("api")}`,
      cwd: "..",
      url: `${API}/health`,
      timeout: 60_000,
    },
    {
      command:
        "pnpm --filter @documind/web build && pnpm --filter @documind/web exec next start --port 3100",
      cwd: "..",
      url: `${WEB}/login`,
      timeout: 180_000,
    },
    { command: start("worker"), cwd: "..", wait: { stdout: /Waiting for documents/ } },
  ],
});
