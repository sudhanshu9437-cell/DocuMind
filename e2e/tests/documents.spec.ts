import { samplePdf, samplePhoto, SAMPLES } from "@documind/ai/samples";
import { addDays, dateIn } from "@documind/shared";
import { expect, test } from "@playwright/test";
import { conversation, cleanUpUser, logIn, newEmail, shot } from "./helpers.ts";

const email = newEmail();
cleanUpUser(email);
test.skip(process.env.AI_PROVIDER !== "local", "Expects the exact results of the built-in rules");

test("a document is read, checked, remembered, asked about and deleted", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));

  const inTenDays = addDays(dateIn("Asia/Dubai"), 10).split("-").reverse().join("/");
  const bill = SAMPLES[0]!.lines.map((line) =>
    line.startsWith("Due Date")
      ? `Due Date: ${inTenDays}`
      : line.replace("28/12/2026", "01/12/2026"),
  );
  await logIn(page, email);
  await expect(page.getByRole("heading", { name: "Add your first document" })).toBeVisible();
  await shot(page, "20-home-empty");

  // Add two files at once: a PDF and a file that only pretends to be one.
  await page.getByRole("button", { name: "Add document" }).click();
  await page.getByLabel("Choose files").setInputFiles([
    { name: "bill.pdf", mimeType: "application/pdf", buffer: Buffer.from(await samplePdf(bill)) },
    { name: "fake.pdf", mimeType: "application/pdf", buffer: Buffer.from("not a pdf") },
  ]);
  // Nothing is added before the person has said what the files are.
  await expect(page.getByRole("heading", { name: "Add 2 documents" })).toBeVisible();
  await shot(page, "21-details");
  await page.getByRole("button", { name: "Add all 2" }).click();
  await expect(page.getByText("This file is not a real PDF")).toBeVisible();
  await shot(page, "21-upload");
  await page.getByRole("link", { name: "Open", exact: true }).click();

  // The worker reads it and the page updates by itself.
  await expect(page.getByRole("heading", { name: "What we found" })).toBeVisible({
    timeout: 45_000,
  });
  await expect(page.getByText("7 still to check.")).toBeVisible();
  await expect(page.getByText("•••• 4821").first()).toBeVisible();
  await shot(page, "22-document", true);

  const fact = (label: string) =>
    page
      .getByRole("listitem")
      .filter({ has: page.getByRole("heading", { name: label, exact: true }) });
  await fact("Due date").getByRole("button", { name: "Show source" }).click();
  await expect(page.getByRole("dialog").getByTestId("highlight").first()).toBeVisible();
  await shot(page, "23-source");
  await page.keyboard.press("Escape");

  // Confirming a due date offers a reminder. Nothing is scheduled without asking.
  await fact("Due date").getByRole("button", { name: "Correct" }).click();
  await page.getByRole("button", { name: "Remind me" }).click();
  await expect(page.getByText(/Next email/)).toBeVisible();
  await fact("Amount due").getByRole("button", { name: "Change" }).click();
  await fact("Amount due").getByRole("textbox").fill("1,500");
  await fact("Amount due").getByRole("button", { name: "Save" }).click();
  await expect(fact("Amount due").getByText("Corrected by you")).toBeVisible();
  await expect(fact("Amount due").getByText("₹1,500")).toBeVisible();
  await fact("Units used").getByRole("button", { name: "Wrong" }).click();
  await expect(page.getByText("4 still to check.")).toBeVisible();
  await shot(page, "24-checked", true);

  // Questions are answered from the corrected facts, with a source.
  await page.getByRole("link", { name: "Home" }).click();
  await expect(page.getByRole("heading", { name: "What is coming up" })).toBeVisible();
  // The panel at the top keeps its size when slow data arrives, so nothing below it jumps.
  await page.route("**/radar", async (route) => {
    await new Promise((done) => setTimeout(done, 1500));
    await route.continue();
  });
  await page.reload();
  const panelHeight = () =>
    page.locator("main header").evaluate((element: HTMLElement) => element.offsetHeight);
  await expect(page.getByRole("heading", { name: "What is coming up" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Recent documents" })).toHaveCount(0);
  const early = await panelHeight();
  await expect(page.getByRole("heading", { name: "Recent documents" })).toBeVisible();
  expect(await panelHeight()).toBe(early);
  const animation = await page
    .locator("main header")
    .evaluate((element) => getComputedStyle(element).animation);
  expect(animation).toContain("0.9s");
  await page.unroute("**/radar");
  await expect(page.getByRole("heading", { name: "Pay the electricity bill" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await shot(page, "25-home", true);
  await page
    .getByLabel("Ask about your documents")
    .fill("What amount is due on the electricity bill?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(
    conversation(page).getByText("Amount due: ₹1,500.", { exact: false }).first(),
  ).toBeVisible();
  await expect(page).toHaveURL(/thread=/);
  await page.getByLabel("Your question").fill("When is my flight to Delhi?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(
    conversation(page).getByText("I could not find this in your documents.").first(),
  ).toBeVisible();
  await shot(page, "26-ask", true);
  await page.reload();
  await expect(conversation(page).getByText("When is my flight to Delhi?").first()).toBeVisible();
  await page.getByRole("list", { name: "Sources" }).getByRole("link").first().click();
  await expect(page.getByRole("heading", { name: "What we found" })).toBeVisible();

  // A suggested question, asked about one document, and a reminder from its answer.
  // The way back leads to the same chat, from the document and from the menu.
  await page.getByRole("link", { name: "Back to chat" }).click();
  await expect(conversation(page).getByText("When is my flight to Delhi?").first()).toBeVisible();
  await expect(page).toHaveURL(/thread=/);
  await page.getByRole("list", { name: "Sources" }).getByRole("link").first().click();
  await expect(page.getByRole("heading", { name: "What we found" })).toBeVisible();
  await page.goBack();
  await expect(conversation(page).getByText("When is my flight to Delhi?").first()).toBeVisible();
  await page.getByRole("link", { name: "Home" }).click();
  await page.getByRole("link", { name: "Ask", exact: true }).click();
  await expect(conversation(page).getByText("When is my flight to Delhi?").first()).toBeVisible();
  await page.getByRole("button", { name: "New chat" }).click();
  await expect(page.getByText("You could ask")).toBeVisible();
  await shot(page, "26-ask-start", true);
  await page.getByLabel("Look in").selectOption({ index: 1 });
  await page.getByRole("button", { name: "When is the electricity bill due?" }).click();
  await expect(page.getByLabel("Look in")).not.toHaveValue("");
  await page.getByRole("button", { name: "Remind me" }).click();
  await expect(page.getByLabel("Due date")).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  await page.keyboard.press("Escape");
  await shot(page, "26-ask-answer", true);
  await page.getByLabel("Your question").fill("When is my flight to Delhi?");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByRole("button", { name: "Look in all documents" }).click();
  await expect(page.getByText("Name the paper or the person", { exact: false })).toBeVisible();

  // A phone photo goes through text recognition.
  await page.getByRole("link", { name: "Home" }).click();
  await page.getByRole("button", { name: "Add document" }).click();
  await page.getByLabel("Take a photo").setInputFiles({
    name: "puc.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from(await samplePhoto(SAMPLES[3]!.lines)),
  });
  await shot(page, "21-details-photo");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("link", { name: "Open", exact: true }).click();
  await expect(fact("Valid until").getByText("4 Mar 2027")).toBeVisible({ timeout: 45_000 });
  await fact("Valid until").getByRole("button", { name: "Correct" }).click();
  await expect(page.getByRole("heading", { name: "Renew the vehicle document" })).toBeVisible();

  await page.getByRole("link", { name: "Home" }).click();
  await page.getByRole("button", { name: "Add reminder" }).click();
  await page.getByLabel("What should we remind you about?").fill("Pay the rent");
  await page.getByLabel("Due date").fill(addDays(dateIn("Asia/Dubai"), 3));
  await page.getByLabel("Repeat").selectOption("monthly");
  await shot(page, "27-reminder-form");
  await page.getByRole("button", { name: "Save reminder" }).click();
  await expect(page.getByRole("heading", { name: "Pay the rent" })).toBeVisible();

  // The same pages on a large screen, where the source is shown next to the facts.
  const context = await browser.newContext({
    viewport: { width: 1280, height: 860 },
    storageState: await page.context().storageState(),
  });
  const wide = await context.newPage();
  await wide.goto("/home");
  await expect(wide.getByRole("heading", { name: "Pay the rent" })).toBeVisible();
  await shot(wide, "28-home-desktop", true);
  await wide
    .getByRole("link", { name: /to check/ })
    .nth(1)
    .click();
  await wide.getByRole("button", { name: "Show source" }).first().click();
  await expect(wide.getByTestId("highlight").first()).toBeVisible();
  await shot(wide, "29-document-desktop");
  await wide.getByRole("link", { name: "Ask", exact: true }).click();
  await wide
    .getByRole("region", { name: "Earlier chats" })
    .getByRole("button", { name: "When is my flight to Delhi?", exact: true })
    .first()
    .click();
  await expect(
    conversation(wide).getByText("I could not find this in your documents.").first(),
  ).toBeVisible();
  await shot(wide, "30-ask-desktop");
  await wide.goto("/privacy");
  await shot(wide, "31-privacy-desktop");
  await context.close();

  // Take everything out, then delete everything.
  await page.getByRole("link", { name: "Settings" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download my data" }).click();
  expect((await download).suggestedFilename()).toBe("my-documents.zip");
  await shot(page, "32-settings", true);
  await page.getByRole("button", { name: "Delete account" }).click();
  await expect(page.getByRole("button", { name: "Delete everything" })).toBeDisabled();
  await page.getByLabel("Type your email address to confirm").fill(email);
  await page.getByRole("button", { name: "Delete everything" }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(problems).toEqual([]);
});
