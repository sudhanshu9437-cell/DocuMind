import { samplePdf, SAMPLES } from "@documind/ai/samples";
import { expect, test } from "@playwright/test";
import { cleanUpUser, logIn, newEmail, shot } from "./helpers.ts";

const [owner, other] = [newEmail(), newEmail()];
const username = `ravi_${Date.now().toString(36)}`;
cleanUpUser(owner);
cleanUpUser(other);
test.skip(process.env.AI_PROVIDER !== "local", "Expects the exact results of the built-in rules");

test("a document is shared, read, downloaded, saved and no longer shared", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const guest = await context.newPage();
  const problems: string[] = [];
  for (const p of [page, guest]) p.on("pageerror", (error) => problems.push(error.message));

  await logIn(page, owner);
  await page.getByRole("button", { name: "Add document" }).click();
  await page.getByLabel("Choose files").setInputFiles({
    name: "bill.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await samplePdf(SAMPLES[0]!.lines)),
  });
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("link", { name: "Open", exact: true }).click();
  const openShare = page.getByRole("button", { name: "Share", exact: true });
  await expect(openShare).toBeVisible({ timeout: 45_000 });
  const documentUrl = page.url();

  // The other person only gives their username.
  await logIn(guest, other);
  await guest.getByRole("link", { name: "Profile" }).click();
  await guest.getByLabel("Username").fill(username);
  await guest.getByRole("button", { name: "Save" }).click();
  await expect(guest.getByText("Saved.")).toBeVisible();

  // The owner finds them and adds them, so they can be chosen as a friend.
  await page.getByRole("link", { name: "Shared", exact: true }).click();
  await page.getByRole("searchbox").fill(`@${username}`);
  await page.getByRole("button", { name: `Add @${username} as a friend` }).click();
  await expect(page.getByRole("region", { name: "People" }).getByText("Friend")).toBeVisible();
  await page.goto(documentUrl);
  await openShare.click();
  await page.getByLabel("Username or email address").fill("nobody_here");
  await page.getByRole("dialog").getByRole("button", { name: "Share", exact: true }).click();
  await expect(page.getByText("Nobody has this username.")).toBeVisible();
  await page.getByRole("button", { name: `Share with @${username}` }).click();
  await expect(page.getByRole("status").filter({ hasText: "Shared with" })).toBeVisible();
  await expect(page.getByRole("button", { name: `Share with @${username}` })).toHaveCount(0);
  await shot(page, "50-share");

  // The badge stays while the document is unopened, also after looking at the list.
  await guest.getByRole("link", { name: "Home" }).click();
  const badge = guest.getByRole("link", { name: /^Shared.*1 new$/ });
  await expect(badge).toBeVisible();
  await badge.click();
  await expect(guest.getByText("New", { exact: true })).toBeVisible();
  await expect(guest.getByRole("tab", { name: "Received (1)" })).toBeVisible();
  await guest.waitForTimeout(500); // the cards fade in
  await shot(guest, "51-received", true);
  await guest.setViewportSize({ width: 360, height: 800 });
  await shot(guest, "51-received-phone", true);
  await guest.setViewportSize({ width: 1280, height: 860 });
  await guest.getByRole("link", { name: /From / }).click();
  await expect(guest.getByText("Shared by")).toBeVisible();
  await expect(guest.getByRole("link", { name: "Shared", exact: true }).first()).toBeVisible();
  await expect(badge).toHaveCount(0);
  await guest.getByRole("button", { name: "Show source" }).first().click();
  await expect(guest.getByTestId("highlight").first()).toBeVisible();
  await guest.waitForTimeout(1000); // the marker animation
  await shot(guest, "52-shared-document", true);
  const download = guest.waitForEvent("download");
  await guest.getByRole("button", { name: "Download" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/);

  await guest.setViewportSize({ width: 390, height: 800 });
  await shot(guest, "53-shared-document-phone", true);
  await guest.getByRole("button", { name: "Save to my documents" }).click();
  const copy = guest.getByRole("link", { name: "Open your saved copy" });
  await expect(copy).toBeVisible();

  // After sharing stops, only the saved copy is left.
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Shared", exact: true }).click();
  await page.getByRole("tab", { name: "Sent (1)" }).click();
  await expect(page.getByText(`To @${username}`)).toBeVisible();
  await page.waitForTimeout(500);
  await shot(page, "54-sent", true);
  await page.getByRole("button", { name: /^Stop sharing/ }).click();
  await expect(page.getByRole("tab", { name: "Sent (0)" })).toBeVisible();
  await copy.click();
  await expect(guest.getByRole("heading", { name: "What we found" })).toBeVisible({
    timeout: 45_000,
  });
  await guest.getByRole("link", { name: "Shared", exact: true }).click();
  await expect(guest.getByRole("tab", { name: "Received (0)" })).toBeVisible();
  await guest.waitForTimeout(500);
  await shot(guest, "55-received-empty-phone", true);

  await context.close();
  expect(problems).toEqual([]);
});
