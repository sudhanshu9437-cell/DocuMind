import { randomUUID } from "node:crypto";
import { env, testInboxUrl } from "@documind/config";
import { createDb, schema } from "@documind/db";
import { expect, test, type Page } from "@playwright/test";
import { eq } from "drizzle-orm";

export const newEmail = () => `e2e-${randomUUID()}@example.com`;

/** Never send real emails to made-up addresses. */
export const needsMailpit = () =>
  test.skip(!testInboxUrl(env), "Needs Mailpit: set SMTP_HOST=localhost in .env");

/** These tests run against the development database, so remove their user afterwards. */
export const cleanUpUser = (email: string) =>
  test.afterAll(async () => {
    const database = createDb(env.DATABASE_URL, { max: 1 });
    await database.db.delete(schema.users).where(eq(schema.users.email, email));
    await database.close();
  });

export async function readCode(email: string): Promise<string> {
  const query = encodeURIComponent(`to:${email}`);
  let code = "";
  await expect(async () => {
    const res = await fetch(`http://localhost:8025/api/v1/search?query=${query}`);
    const { messages } = (await res.json()) as { messages: { Snippet: string }[] };
    code = /code is (\d{6})/.exec(messages[0]?.Snippet ?? "")?.[1] ?? "";
    expect(code).not.toBe("");
  }).toPass({ timeout: 10_000 });
  return code;
}

export async function logIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Send login code" }).click();
  await expect(page.getByLabel("Login code")).toBeVisible();
  await page.getByLabel("Login code").fill(await readCode(email));
  await expect(page).toHaveURL(/\/home$/);
}

/**
 * Checks that nothing sticks out sideways. Set SCREENSHOTS=1 to also save a picture of the
 * screen for a visual check.
 */
export async function shot(page: Page, name: string, fullPage = false) {
  const extra = await page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    return scrollWidth - clientWidth;
  });
  expect(extra, `${name} is too wide`).toBeLessThanOrEqual(0);
  if (process.env.SCREENSHOTS) {
    await page.screenshot({ path: `test-results/${name}.png`, fullPage });
  }
}
