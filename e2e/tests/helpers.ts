import { randomUUID } from "node:crypto";
import { env } from "@documind/config";
import { createDb, schema } from "@documind/db";
import { expect, test, type Page } from "@playwright/test";
import { eq } from "drizzle-orm";

export const newEmail = () => `e2e-${randomUUID()}@example.com`;

export const PASSWORD = "a-good-password";

/** Leaves the test database empty. */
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

/** Creates an account, which also logs in. */
export async function logIn(page: Page, email: string) {
  // All tests share one IP address, so together they would run into the login limits.
  const database = createDb(env.DATABASE_URL, { max: 1 });
  await database.db.delete(schema.rateLimits);
  await database.close();
  await page.goto("/login");
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByLabel("6-digit code")).toBeVisible();
  await page.getByLabel("6-digit code").fill(await readCode(email));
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

/** The messages of the open chat. The list of earlier chats repeats some of their text. */
export const conversation = (page: Page) => page.getByRole("list", { name: "Conversation" });
