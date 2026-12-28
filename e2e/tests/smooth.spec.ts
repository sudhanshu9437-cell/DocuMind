import { samplePdf, SAMPLES } from "@documind/ai/samples";
import { expect, test, type Page } from "@playwright/test";
import { cleanUpUser, logIn, newEmail, shot } from "./helpers.ts";

const email = newEmail();
cleanUpUser(email);
test.skip(process.env.AI_PROVIDER !== "local", "Expects the exact results of the built-in rules");

type Watched = Window & { overlaps: Record<string, number>; drawn: number; heights: number[] };

/** Looks at every drawn frame: no part may cover the next one, or stick out of its list. */
const watch = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as Watched;
    w.overlaps = {};
    w.drawn = 0;
    w.heights = [];
    const name = (e: Element) => `${e.tagName} "${(e.textContent ?? "").trim().slice(0, 25)}"`;
    const report = (what: string, pixels: number) => {
      if (pixels > 1) w.overlaps[what] = Math.max(w.overlaps[what] ?? 0, Math.round(pixels));
    };
    function look() {
      w.drawn++;
      const height = document.documentElement.scrollHeight;
      if (w.heights.at(-1) !== height) w.heights.push(height);
      for (const parent of document.querySelectorAll("main, main *:not(svg, svg *)")) {
        const parts = [...parent.children]
          .filter((e) => !["absolute", "fixed"].includes(getComputedStyle(e).position))
          .map((e) => ({ e, box: e.getBoundingClientRect() }))
          .filter(({ box }) => box.width > 1 && box.height > 1);
        const outer = parent.getBoundingClientRect();
        for (const [i, { e, box }] of parts.entries()) {
          if (e.tagName === "LI") report(`${name(e)} out of its list`, box.bottom - outer.bottom);
          const next = parts[i + 1];
          if (!next || getComputedStyle(e).display === "inline") continue;
          const beside = next.box.left >= box.right - 1 || next.box.right <= box.left + 1;
          if (!beside) {
            const covered = Math.min(box.bottom, next.box.bottom) - Math.max(box.top, next.box.top);
            report(`${name(e)} over ${name(next.e)}`, covered);
          }
        }
      }
      requestAnimationFrame(look);
    }
    requestAnimationFrame(look);
  });

test("parts of a page never overlap while they appear", async ({ page }) => {
  test.setTimeout(120_000);
  await watch(page);
  await logIn(page, email);
  const open = (name: string) => page.getByRole("link", { name, exact: true }).click();

  await open("Folders");
  for (const name of ["Papa", "Maa"]) {
    if (name === "Papa") await page.getByRole("button", { name }).click();
    else {
      await page.getByRole("button", { name: "New folder" }).click();
      await page.getByLabel("Folder name").fill(name);
      await page.getByRole("button", { name: "Create folder" }).click();
    }
    await expect(page.getByRole("heading", { name })).toBeVisible();
  }
  await open("Home");
  await page.getByRole("button", { name: "Add document" }).click();
  await page.getByLabel("Choose files").setInputFiles({
    name: "bill.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await samplePdf(SAMPLES[0]!.lines)),
  });
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("link", { name: "Open", exact: true }).click();
  await expect(page.getByRole("heading", { name: "What we found" })).toBeVisible({
    timeout: 45_000,
  });

  // A confirmed date brings a new section, which moves the rest down.
  await page.evaluate(() => ((window as unknown as Watched).heights = []));
  await page.getByRole("button", { name: "Correct" }).first().click();
  await expect(page.getByRole("heading", { name: "Reminders" })).toBeVisible();
  await page.waitForTimeout(600);
  const heights = await page.evaluate(() => (window as unknown as Watched).heights);
  expect(heights.length, "opens in many small steps").toBeGreaterThan(5);
  await shot(page, "60-new-section");
  await page.getByRole("button", { name: "Remind me" }).click();
  await expect(page.getByRole("button", { name: "Mark as done" })).toBeVisible();

  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 860 });
    for (const name of ["Home", "Folders", "Shared", "Settings", "Profile"]) {
      await open(name);
      await page.waitForTimeout(1200); // until everything has arrived
      await shot(page, `61-${name.toLowerCase()}-${width}`, true);
    }
  }
  const { overlaps, drawn } = await page.evaluate(() => {
    const { overlaps, drawn } = window as unknown as Watched;
    return { overlaps, drawn };
  });
  expect(drawn).toBeGreaterThan(200);
  expect(overlaps).toEqual({});
});
