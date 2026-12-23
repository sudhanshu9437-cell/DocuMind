import { expect, test } from "@playwright/test";
import { cleanUpUser, needsMailpit, newEmail, readCode, shot } from "./helpers.ts";

const email = newEmail();
needsMailpit();
cleanUpUser(email);

test("a new user logs in, manages folders and signs out", async ({ page }) => {
  await page.goto("/folders");
  await expect(page).toHaveURL(/\/login$/);

  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await shot(page, "1-landing");
  await page.getByRole("link", { name: "Add your first document" }).click();

  await page.getByLabel("Email address").fill(email);
  await shot(page, "2-login");
  await page.getByRole("button", { name: "Send login code" }).click();
  // Locally the page must say where the code really is.
  await expect(page.getByText("This email was not sent to your real inbox")).toBeVisible();
  const inbox = page.getByRole("link", { name: "Open test inbox" });
  await expect(inbox).toHaveAttribute("href", "http://localhost:8025");
  await shot(page, "3-code");
  const code = await readCode(email);

  await page.getByLabel("Login code").fill(code === "000000" ? "111111" : "000000");
  await expect(page.getByText("That code is wrong or has expired")).toBeVisible();
  await page.getByLabel("Login code").fill(code); // logs in by itself after the 6th digit
  await expect(page.getByRole("heading", { name: "Add your first document" })).toBeVisible();
  await page.getByRole("link", { name: "Folders", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Family folders" })).toBeVisible();
  await shot(page, "4-empty");

  await page.getByRole("button", { name: "Papa" }).click();
  await expect(page.getByRole("heading", { name: "Papa" })).toBeVisible();

  await page.getByRole("button", { name: "New folder" }).click();
  await page.getByLabel("Folder name").fill("papa");
  await page.getByRole("button", { name: "Create folder" }).click();
  await expect(page.getByText("You already have a folder with this name.")).toBeVisible();
  await page.getByLabel("Folder name").fill("Scooter");
  await page.getByText("Vehicle or home").click();
  await shot(page, "5-dialog");
  await page.getByRole("button", { name: "Create folder" }).click();
  await expect(page.getByRole("heading", { name: "Scooter" })).toBeVisible();

  await page.getByRole("button", { name: "Options for Papa" }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.getByLabel("Folder name").fill("Maa");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Maa" })).toBeVisible();

  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByLabel("Time zone")).toHaveValue("Asia/Dubai");
  await page.getByLabel("Your name").fill("Asha");
  await page.getByLabel("Time zone").selectOption("Europe/London");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await shot(page, "6-settings");
  await page.reload();
  await expect(page.getByLabel("Your name")).toHaveValue("Asha");
  await expect(page.getByLabel("Time zone")).toHaveValue("Europe/London");

  await page.getByRole("link", { name: "Home" }).click();
  await expect(page.getByText("Namaste, Asha")).toBeVisible();
  await page.getByRole("link", { name: "Folders", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Scooter" })).toBeVisible();
  await shot(page, "7-folders");
  if (process.env.SCREENSHOTS) {
    await page.setViewportSize({ width: 1280, height: 800 });
    await shot(page, "8-folders-desktop");
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Open my papers" }).first()).toBeVisible();
    await shot(page, "9-landing-desktop");
    await page.goto("/folders");
  }

  await page.getByRole("button", { name: "Options for Maa" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete folder" }).click();
  await expect(page.getByRole("heading", { name: "Maa" })).toHaveCount(0);

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await shot(page, "10-login-last");
  await page.goto("/folders");
  await expect(page).toHaveURL(/\/login$/);
});
