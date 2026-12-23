import { defineConfig, devices } from "@playwright/test";

const ci = Boolean(process.env.CI);

export default defineConfig({
  testDir: "./tests",
  timeout: 45_000,
  forbidOnly: ci,
  use: {
    ...devices["Pixel 7"], // mobile first
    // Uses the installed Edge locally, so no browser download is needed.
    ...(ci ? {} : { channel: "msedge" }),
    baseURL: "http://localhost:3000",
    timezoneId: "Asia/Dubai",
    trace: "retain-on-failure",
  },
  webServer: [
    ...["http://localhost:3000/login", "http://localhost:4000/health"].map((url, i) => ({
      command: `pnpm --filter @documind/${i === 0 ? "web" : "api"} dev`,
      cwd: "..",
      url,
      reuseExistingServer: !ci,
      timeout: 60_000,
    })),
    // The worker has no web address to wait for. Locally it runs as part of `pnpm dev`.
    ...(ci
      ? [
          {
            command: "pnpm --filter @documind/worker dev",
            cwd: "..",
            wait: { stdout: /Waiting for/ },
          },
        ]
      : []),
  ],
});
