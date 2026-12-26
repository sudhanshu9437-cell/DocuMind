import { samplePdf, SAMPLES } from "@documind/ai/samples";
import { expect, test } from "@playwright/test";
import { conversation, cleanUpUser, logIn, newEmail, shot } from "./helpers.ts";

const email = newEmail();
cleanUpUser(email);

test("the opening scene ends by itself and can be skipped", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Skip intro" })).toBeVisible();
  if (process.env.SCREENSHOTS) {
    for (const at of [500, 1100, 1700, 2600, 3300]) {
      await page.waitForFunction((ms) => Number(document.timeline.currentTime) >= ms, at);
      await page.screenshot({ path: `test-results/40-intro-${at}.png` });
    }
  }
  await expect(page.getByTestId("intro")).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: "Skip intro" }).click();
  await expect(page.getByTestId("intro")).toHaveCount(0);
  await shot(page, "41-landing");
});

test("a PAN number is found by asking, with its document", async ({ page, browser }) => {
  test.setTimeout(90_000);
  await logIn(page, email);
  await page.goto("/folders");
  await page.getByRole("button", { name: "Papa" }).click();
  await page.getByRole("link", { name: "Papa" }).click();
  await page.getByRole("button", { name: "Add document" }).click();
  const pan = SAMPLES.find((s) => s.name === "pan-card")!;
  const marks = SAMPLES.find((s) => s.name === "marksheet")!;
  await page.getByLabel("Choose files").setInputFiles(
    await Promise.all(
      [pan, marks].map(async ({ name, lines }) => ({
        name: `${name}.pdf`,
        mimeType: "application/pdf",
        buffer: Buffer.from(await samplePdf(lines)),
      })),
    ),
  );
  await expect(page.getByLabel("Folder").first()).toHaveValue(/.+/); // the folder we are in
  await page.getByRole("button", { name: "Add all 2" }).click();
  await expect(page.getByRole("link", { name: "Open", exact: true })).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("listitem").getByText("PAN card", { exact: true }).first(),
  ).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText("Reading…")).toHaveCount(0, { timeout: 30_000 });

  // Cancel adds nothing. A name and type that are given are kept.
  const add = async (button: string) => {
    await page.getByRole("button", { name: "Add document" }).click();
    await page.getByLabel("Choose files").setInputFiles({
      name: "scan0001.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(await samplePdf(["Dear customer", "Welcome to the library."])),
    });
    await page.getByLabel("Name").fill("Library letter");
    await page.getByLabel("Type", { exact: true }).selectOption({ label: "Other document" });
    await page.getByRole("button", { name: button, exact: true }).click();
  };
  await add("Cancel");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Library letter")).toHaveCount(0);
  await add("Add");
  await expect(page.getByRole("link", { name: "Open", exact: true })).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("link", { name: "Library letter Other document" })).toBeVisible({
    timeout: 30_000,
  });

  // Search and star inside the folder.
  await page.getByLabel("Search in Papa").fill("marks");
  await expect(page.getByRole("button", { name: /^Star / })).toHaveCount(1);
  await page.getByRole("button", { name: /^Star / }).click();
  await expect(page.getByRole("button", { name: /^Star / })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await shot(page, "42-folder");
  await page.getByRole("link", { name: "Folders", exact: true }).first().click();
  await page.getByLabel("Search folders and documents").fill("sample pan");
  await expect(page.getByRole("heading", { name: "Documents", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Star / })).toHaveCount(1);
  await page.getByRole("button", { name: "Clear search" }).click();
  await shot(page, "43-folders", true);

  // Starred documents have their own place next to the folders.
  await page.getByRole("link", { name: "Starred documents 1 document" }).click();
  await expect(page.getByRole("heading", { name: "Starred documents" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Star / })).toHaveCount(1);
  await shot(page, "44-starred", true);
  await page.getByRole("button", { name: /^Star / }).click();
  await expect(page.getByText("Tap the star on a document", { exact: false })).toBeVisible();
  await page.getByRole("link", { name: "Home" }).click();
  await expect(page.getByRole("heading", { name: "Recent documents" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Starred" })).toHaveCount(0);

  await page.getByRole("link", { name: "Ask", exact: true }).click();
  await shot(page, "45-ask-empty", true);
  await page.getByLabel("Your question").fill("What is Papa's PAN card number?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(conversation(page).getByText("ABCPS1234F")).toBeVisible();
  await page.getByRole("button", { name: "View", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("img")).toBeVisible();
  await shot(page, "46-ask-view");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Edit question" }).click();
  await page.getByLabel("Your question").fill("What is the percentage in the marksheet?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(conversation(page).getByText("85.33").first()).toBeVisible();
  await expect(conversation(page).getByText("ABCPS1234F")).toHaveCount(0);

  // Only the messages scroll. The box to type in stays where it is.
  for (const question of ["What are the total marks?", "Show me Papa's PAN card"]) {
    await page.getByLabel("Your question").fill(question);
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByRole("button", { name: "Answer again" })).toBeVisible();
  }
  const box = () => page.getByLabel("Your question").boundingBox();
  const before = await box();
  await page.mouse.move(200, 300);
  await page.mouse.wheel(0, -2000);
  await expect(
    conversation(page).getByText("What is the percentage in the marksheet?").first(),
  ).toBeInViewport();
  expect(await box()).toEqual(before);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await shot(page, "46-ask-scrolled");

  await page.getByRole("button", { name: "Earlier chats" }).click();
  await page.getByRole("button", { name: /^Options for/ }).click();
  await page.getByRole("menuitem", { name: "Pin to top" }).click();
  await expect(page.getByRole("heading", { name: "Pinned" })).toBeVisible();
  await page.getByRole("textbox", { name: "Search chats" }).fill("nothing like this");
  await expect(
    page.getByRole("dialog").getByText("No chat matches", { exact: false }),
  ).toBeVisible();
  await page.getByRole("textbox", { name: "Search chats" }).fill("85.33");
  await expect(page.getByRole("button", { name: /^Options for/ })).toHaveCount(1);
  await shot(page, "46-history");
  await page.getByRole("button", { name: /^Options for/ }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Papa papers");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: "Papa papers", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");

  // The theme is remembered.
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByText("Dark", { exact: true }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await shot(page, "47-settings-dark", true);

  if (process.env.SCREENSHOTS) {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 860 },
      isMobile: false,
      hasTouch: false,
      storageState: await page.context().storageState(),
    });
    const wide = await context.newPage();
    for (const theme of ["dark", "light"]) {
      await wide.goto("/ask");
      await wide.evaluate((value) => localStorage.setItem("theme", value), theme);
      for (const path of ["home", "folders", "ask"]) {
        await wide.goto(`/${path}`);
        await wide.waitForLoadState("networkidle");
        await shot(wide, `48-${path}-${theme}`, true);
      }
      await wide.getByRole("button", { name: "New chat" }).click();
      await wide.getByRole("button", { name: "Hide earlier chats" }).click();
      await expect(wide.getByRole("region", { name: "Earlier chats" })).toHaveCount(0);
      await shot(wide, `48-ask-panel-hidden-${theme}`);
      await wide.getByRole("button", { name: "Show earlier chats" }).click();
      await wide.getByLabel("Your question").fill("What is Papa's PAN number?");
      await wide.getByRole("button", { name: "Send" }).click();
      await expect(conversation(wide).getByText("ABCPS1234F")).toBeVisible();
      await wide.waitForLoadState("networkidle");
      await wide.waitForTimeout(500);
      await shot(wide, `49-answer-${theme}`);
      await wide.goto("/folders");
      await wide.getByRole("link", { name: "Papa" }).click();
      await wide.waitForLoadState("networkidle");
      await shot(wide, `49-folder-${theme}`);
    }
    // A long chat: only the messages scroll, next to the edge of the window.
    await wide.goto("/ask");
    for (const question of ["Papa's PAN number", "What are the total marks?", "my PAN number"]) {
      await wide.getByLabel("Your question").fill(question);
      await wide.getByRole("button", { name: "Send" }).click();
      await expect(wide.getByRole("button", { name: "Answer again" })).toBeVisible();
    }
    await wide.mouse.move(900, 400);
    await wide.mouse.wheel(0, -300);
    await wide.waitForTimeout(500);
    await shot(wide, "49-long-chat");
    const scrolling = await wide.evaluate(() =>
      [...document.querySelectorAll("*")]
        .filter((e) => e.scrollHeight > e.clientHeight + 1)
        .filter((e) => ["auto", "scroll"].includes(getComputedStyle(e).overflowY))
        .map((e) => Math.round(innerWidth - e.getBoundingClientRect().right)),
    );
    expect(scrolling).toEqual([0]);
    await wide.goto("/");
    await wide.getByRole("button", { name: "Skip intro" }).click();
    await wide.getByRole("button", { name: "Switch between light and dark" }).click();
    await shot(wide, "49-landing-dark", true);
    await context.close();
  }
});
