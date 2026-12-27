import { expect, test, type Page } from "@playwright/test";
import { cleanUpUser, logIn, newEmail, shot } from "./helpers.ts";

const emails = [newEmail(), newEmail(), newEmail()] as const;
emails.forEach(cleanUpUser);
// Unique, because other tests use the same database.
const id = Date.now().toString(36);

async function setNames(page: Page, name: string, username: string) {
  await page.getByRole("link", { name: "Profile" }).click();
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Username").fill(username);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
}

test("people find each other, add back, skip and remove", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const phone = { viewport: { width: 360, height: 800 } };
  const [ravi, meera] = await Promise.all(
    [0, 1].map(async () => (await browser.newContext(phone)).newPage()),
  );
  const problems: string[] = [];
  for (const p of [page, ravi!, meera!]) p.on("pageerror", (e) => problems.push(e.message));
  // One after the other: signing up clears the shared login limits.
  await logIn(page, emails[0]);
  await logIn(ravi!, emails[1]);
  await logIn(meera!, emails[2]);
  await setNames(page, `Asha ${id}`, `asha_${id}`);
  await setNames(ravi!, `Ravi Kumar ${id}`, `ravi_${id}`);
  await setNames(meera!, `Meera ${id}`, `meera_${id}`);

  await page.setViewportSize({ width: 360, height: 800 });
  await page.getByRole("link", { name: "Shared", exact: true }).click();
  const search = page.getByRole("searchbox", { name: "Find people by name or username" });
  await search.fill("r");
  await expect(page.getByText("Type at least 2 letters.")).toBeVisible();
  await search.fill(`nobody ${id}`);
  await expect(page.getByText("Nobody found")).toBeVisible();
  await search.fill(id);
  await page.getByRole("button", { name: `Add Ravi Kumar ${id} as a friend` }).click();
  await expect(page.getByText("Friend", { exact: true })).toHaveCount(1);
  await shot(page, "60-find-people");
  await page.getByRole("button", { name: `Add Meera ${id} as a friend` }).click();
  await expect(page.getByText("Friend", { exact: true })).toHaveCount(2);
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(page.getByRole("tab", { name: "Received (0)" })).toBeVisible();

  await ravi!.getByRole("link", { name: "Home" }).click();
  await expect(ravi!.getByRole("heading", { name: "Someone added you as a friend" })).toBeVisible();
  await ravi!.waitForTimeout(1200); // the page arrives
  await shot(ravi!, "61-friend-request", true);
  await ravi!.getByRole("button", { name: `Add Asha ${id} back` }).click();
  await expect(ravi!.getByText("is now in your friends")).toBeVisible();
  await shot(ravi!, "62-friend-added");
  await ravi!.getByRole("link", { name: "your friends" }).click();
  await expect(ravi!.getByText(`Asha ${id}`)).toBeVisible();

  await meera!.getByRole("link", { name: "Home" }).click();
  await meera!.getByRole("button", { name: `Skip Asha ${id}` }).click();
  await expect(meera!.getByRole("heading", { name: /added you/ })).toHaveCount(0);
  await meera!.reload();
  await expect(meera!.getByRole("heading", { name: "What is coming up" })).toBeVisible();
  await expect(meera!.getByRole("heading", { name: /added you/ })).toHaveCount(0);

  await page.getByRole("link", { name: "Profile" }).click();
  await expect(page.getByText("Member since")).toBeVisible();
  await page.waitForTimeout(700);
  await shot(page, "63-profile-friends", true);
  await page.getByRole("link", { name: "Friends", exact: true }).click();
  await expect(page.getByRole("heading", { name: "2 friends" })).toBeVisible();
  await page.waitForTimeout(700);
  await shot(page, "64-friends");
  await page.getByRole("button", { name: `Remove Meera ${id}` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("heading", { name: "1 friend" })).toBeVisible();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);

  await page.setViewportSize({ width: 1280, height: 860 });
  await page.getByRole("link", { name: "Shared", exact: true }).click();
  await search.fill(id);
  await expect(page.getByText(`@ravi_${id}`)).toBeVisible();
  await page.waitForTimeout(500);
  await shot(page, "65-find-people-desktop");
  await page.goto("/profile");
  await expect(page.getByText("Member since")).toBeVisible();
  await page.waitForTimeout(700);
  await shot(page, "66-profile-desktop");

  await ravi!.context().close();
  await meera!.context().close();
  expect(problems).toEqual([]);
});
