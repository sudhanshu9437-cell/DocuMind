import { expect, test } from "@playwright/test";
import { cleanUpUser, newEmail, PASSWORD, readCode, shot } from "./helpers.ts";

const NEW_PASSWORD = "an-even-better-one";
const email = newEmail();
cleanUpUser(email);

test("Continue with Google opens Google's login page", async ({ page }) => {
  await page.route("https://accounts.google.com/**", (route) => route.fulfill({ body: "Google" }));
  await page.goto("/login?error=access_denied");
  await expect(page.getByText("Google login was cancelled.")).toBeVisible();
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await expect(page).toHaveURL(/^https:\/\/accounts\.google\.com\//);
  const query = new URL(page.url()).searchParams;
  expect(query.get("client_id")).toBe("e2e-google-client");
  expect(query.get("redirect_uri")).toBe("http://localhost:4100/api/auth/callback/google");
});

test("a new user logs in, manages folders and signs out", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/folders");
  await expect(page).toHaveURL(/\/login$/);

  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await shot(page, "1-landing");
  await page.getByRole("link", { name: "Add your first document" }).click();

  await shot(page, "2-login");
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await shot(page, "2-signup");
  await page.getByRole("button", { name: "Create account" }).click();
  // Locally the page must say where the code really is.
  await expect(page.getByText("This email was not sent to your real inbox")).toBeVisible();
  const inbox = page.getByRole("link", { name: "Open test inbox" });
  await expect(inbox).toHaveAttribute("href", "http://localhost:8025");
  await shot(page, "3-code");
  const code = await readCode(email);

  await page.getByLabel("6-digit code").fill(code === "000000" ? "111111" : "000000");
  await expect(page.getByText("That code is wrong or has expired")).toBeVisible();
  await page.getByLabel("6-digit code").fill(code); // logs in by itself after the 6th digit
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
  await page.getByLabel("Time zone").selectOption("Europe/London");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await shot(page, "6-settings");
  await page.reload();
  await expect(page.getByLabel("Time zone")).toHaveValue("Europe/London");

  await page.getByRole("link", { name: "Profile" }).click();
  await page.getByLabel("Your name").fill("Asha");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Asha" })).toBeVisible();
  await shot(page, "6-profile", true);
  await page.getByRole("button", { name: "Change password" }).click();
  await page.getByLabel("Password", { exact: true }).fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByLabel("6-digit code")).toBeVisible();
  await expect(async () => expect(await readCode(email)).not.toBe(code)).toPass();
  await page.getByLabel("6-digit code").fill(await readCode(email));
  await expect(page.getByText("Password saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Your name")).toHaveValue("Asha");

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
    await shot(page, "9-landing-desktop", true);
    await page.goto("/profile");
    await expect(page.getByText("Member since")).toBeVisible();
    await shot(page, "9-profile-desktop", true);
    await page.goto("/folders");
  }

  await page.getByRole("button", { name: "Options for Maa" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete folder" }).click();
  await expect(page.getByRole("heading", { name: "Maa" })).toHaveCount(0);

  await page.getByRole("link", { name: "Profile" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("button", { name: "Stay signed in" }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\/profile$/);
  await page.getByRole("button", { name: "Sign out" }).click();
  await shot(page, "10-sign-out");
  const confirmSignOut = page.getByRole("alertdialog").getByRole("button", { name: "Sign out" });
  await page.route("**/sign-out", (route) => route.abort());
  await confirmSignOut.click();
  await expect(page.getByText("Could not sign out. Please try again.")).toBeVisible();
  await page.unroute("**/sign-out");
  await confirmSignOut.click();
  await expect(page).toHaveURL(/\/login$/);
  await shot(page, "10-login-last");
  await page.goto("/folders");
  await expect(page).toHaveURL(/\/login$/);

  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("not-the-password");
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page.getByText("Wrong email or password.")).toBeVisible();
  await page.getByLabel("Password", { exact: true }).fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page.getByText("Namaste, Asha")).toBeVisible();
});
