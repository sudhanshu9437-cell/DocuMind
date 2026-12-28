import { readFile } from "node:fs/promises";
import { samplePdf, SAMPLES } from "@documind/ai/samples";
import { expect, test, type Page } from "@playwright/test";
import { cleanUpUser, logIn, newEmail, shot } from "./helpers.ts";

const [phoneUser, computerUser] = [newEmail(), newEmail()];
cleanUpUser(phoneUser);
cleanUpUser(computerUser);
test.skip(process.env.AI_PROVIDER !== "local", "Expects the exact results of the built-in rules");

async function openShareDialog(page: Page, email: string) {
  const pdf = Buffer.from(await samplePdf(SAMPLES[0]!.lines));
  await logIn(page, email);
  await page.getByRole("button", { name: "Add document" }).click();
  await page
    .getByLabel("Choose files")
    .setInputFiles({ name: "bill.pdf", mimeType: "application/pdf", buffer: pdf });
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("link", { name: "Open", exact: true }).click();
  const share = page.getByRole("button", { name: "Share", exact: true });
  await expect(share).toBeVisible({ timeout: 45_000 });
  await share.click();
  return pdf;
}

test("the original file goes to the share menu and is not downloaded", async ({ page }) => {
  test.setTimeout(90_000);
  // The real menu belongs to the phone. This records what it is given. The first tap is refused,
  // like a browser does when loading the file took too long.
  await page.addInitScript(() => {
    const shared: { name: string; type: string; size: number }[] = [];
    let taps = 0;
    Object.assign(window, { shared });
    Object.defineProperty(navigator, "canShare", { value: () => true });
    Object.defineProperty(navigator, "share", {
      value: async ({ files }: { files: File[] }) => {
        if (++taps === 1) throw new DOMException("Tap needed", "NotAllowedError");
        if (taps === 3) throw new DOMException("Closed", "AbortError");
        shared.push(...files.map(({ name, type, size }) => ({ name, type, size })));
      },
    });
  });
  let downloads = 0;
  page.on("download", () => downloads++);
  const pdf = await openShareDialog(page, phoneUser);
  const button = page.getByRole("button", { name: "WhatsApp" });
  await button.click();
  const again = page.getByText("The file is ready.");
  await expect(again).toBeVisible();
  await shot(page, "56-whatsapp-phone");
  await button.click();
  await expect(again).toHaveCount(0);
  const shared = await page.evaluate(() => (window as unknown as { shared: unknown }).shared);
  expect(shared).toEqual([
    { name: expect.stringMatching(/.+\.pdf$/), type: "application/pdf", size: pdf.length },
  ]);

  // Closing the menu is not an error.
  await button.click();
  await expect(button).toBeEnabled();
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveCount(0);
  expect(downloads).toBe(0);
  expect(page.context().pages()).toHaveLength(1);
});

test("a browser without file sharing saves the file only when asked", async ({ browser }) => {
  test.setTimeout(90_000);
  const context = await browser.newContext({
    viewport: { width: 1280, height: 860 },
    isMobile: false,
    hasTouch: false,
  });
  const page = await context.newPage();
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "canShare", { value: undefined }),
  );
  let downloads = 0;
  page.on("download", () => downloads++);
  const pdf = await openShareDialog(page, computerUser);
  await shot(page, "57-share-computer");
  await page.getByRole("button", { name: "WhatsApp" }).click();
  await expect(page.getByText("This browser cannot pass files")).toBeVisible();
  expect(downloads).toBe(0);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Save the file" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/.+\.pdf$/);
  expect((await readFile(await download.path())).equals(pdf)).toBe(true);
  await context.close();
});
