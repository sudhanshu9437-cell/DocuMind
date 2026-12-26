import { samplePdf, SAMPLES } from "@documind/ai/samples";
import { expect, test } from "@playwright/test";
import { cleanUpUser, logIn, newEmail, shot } from "./helpers.ts";

const email = newEmail();
cleanUpUser(email);
test.skip(process.env.AI_PROVIDER !== "gemini", "Needs a real AI service: set E2E_AI=gemini");

test("a policy is explained in Hindi, Tamil and Urdu, and Hindi questions work", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await logIn(page, email);
  await page.getByRole("button", { name: "Add document" }).click();
  await page.getByLabel("Choose files").setInputFiles({
    name: "policy.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await samplePdf(SAMPLES[1]!.lines)),
  });
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("link", { name: "Open", exact: true }).click();
  await expect(page.getByRole("heading", { name: "What we found" })).toBeVisible({
    timeout: 90_000,
  });
  await page.getByRole("button", { name: "Other languages" }).click();
  await expect(page.getByRole("menuitemradio")).toHaveCount(21);
  await shot(page, "40-languages");
  await page.keyboard.press("Escape");
  for (const [english, lang] of [
    ["Hindi", "hi"],
    ["Tamil", "ta"],
    ["Urdu", "ur"],
  ] as const) {
    if (lang === "hi") await page.getByRole("button", { name: "हिन्दी" }).click();
    else {
      await page.getByRole("button", { name: /other languages/i }).click();
      await page.getByRole("menuitemradio", { name: english }).click();
    }
    await page.getByRole("button", { name: `Explain in ${english}` }).click();
    await expect(page.locator(`h3[lang=${lang}]`).first()).toBeVisible({ timeout: 60_000 });
    expect(await page.locator("main").innerText()).not.toMatch(/[{}]/);
    await shot(page, `40-explained-${lang}`, true);
  }
  await page.reload(); // saved, so it is shown again without writing it twice
  await page.getByRole("button", { name: "हिन्दी" }).click();
  await expect(page.locator("h3[lang=hi]").first()).toBeVisible();

  await page.getByRole("link", { name: "Ask", exact: true }).click();
  await page.getByLabel("Your question").fill("स्वास्थ्य बीमा कब खत्म होगा?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("list", { name: "Sources" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/31.*2027/).first()).toBeVisible();
  await shot(page, "41-ask-hindi", true);
});
