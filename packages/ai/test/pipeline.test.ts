import { afterAll, describe, expect, it } from "vitest";
import { createLocalProvider, type AiProvider, type RawField } from "../src/index.ts";
import { chunkPages, readFile, understand } from "../src/pipeline.ts";
import { samplePdf, samplePhoto, SAMPLES } from "../src/samples.ts";
import { checkFacts } from "../src/understand.ts";

const local = createLocalProvider();
afterAll(() => local.close());

const values = (facts: { key: string; normalizedValue: string }[]) =>
  Object.fromEntries(facts.map((f) => [f.key, f.normalizedValue]));

describe("digital PDFs", () => {
  it.each(SAMPLES)("reads $name", async ({ lines, docType, expected }) => {
    const { pages, thumbnail } = await readFile(await samplePdf(lines), "application/pdf", local);
    expect(thumbnail.length).toBeGreaterThan(100);
    const result = await understand(pages, local);
    expect(result.docType).toBe(docType);
    expect(values(result.facts)).toEqual(expected);
    for (const fact of result.facts) {
      expect(fact.pageNumber).toBe(1);
      expect(fact.snippet).toBeTruthy();
      expect(fact.boxes.length).toBeGreaterThan(0);
      expect(fact.confidence).toBeGreaterThan(0.5);
    }
  });

  it("never lets a full ID number out of the pipeline", async () => {
    const { lines } = SAMPLES[1]!;
    const { pages } = await readFile(await samplePdf(lines), "application/pdf", local);
    const seen: string[] = [];
    const spy: AiProvider = {
      ...local,
      classify: (p) => (seen.push(JSON.stringify(p)), local.classify(p)),
      extract: (t, p) => (seen.push(JSON.stringify(p)), local.extract(t, p)),
    };
    const result = await understand(pages, spy);
    expect(seen.join()).not.toMatch(/2345 6789 0123/);
    // Full numbers are only in this list, which the worker encrypts.
    const { numbers, ...rest } = result;
    expect(numbers).toMatchObject([
      { key: "policy_number", kind: "policy", value: "SH/2026/00987654" },
      { key: "aadhaar_number", kind: "aadhaar", value: "2345 6789 0123" },
    ]);
    const stored = JSON.stringify({ ...rest, chunks: chunkPages(result.pages) });
    expect(stored).not.toMatch(/2345 6789|00987654/);
    expect(stored).toContain("•••• 7654");
  });

  it("points at the right place on the page", async () => {
    const { lines } = SAMPLES[0]!;
    const { pages } = await readFile(await samplePdf(lines), "application/pdf", local);
    const { facts } = await understand(pages, local);
    const [x, y, width, height] = facts.find((f) => f.key === "due_date")!.boxes[0]!;
    // "Due Date" is line 8, drawn at y = 770 - 7 * 30 = 560 from the bottom of 842.
    expect(x).toBeCloseTo(56 / 595, 2);
    expect(y + height / 2).toBeCloseTo((842 - 560) / 842, 1);
    expect(width).toBeLessThan(0.5);
  });
});

describe("photos and scans", () => {
  it("reads a tilted, blurry phone photo", async () => {
    const { lines, docType } = SAMPLES[0]!;
    const { pages } = await readFile(await samplePhoto(lines), "image/jpeg", local);
    expect(pages[0]!.ocrUsed).toBe(true);
    const result = await understand(pages, local);
    expect(result.docType).toBe(docType);
    expect(values(result.facts)).toMatchObject({ due_date: "2027-01-15", amount_due: "1486" });
  });
});

describe("files that cannot be read", () => {
  it.each([
    ["unreadable_file", Buffer.from("%PDF-1.7 broken"), "application/pdf"],
    ["unreadable_file", Buffer.from("\xff\xd8\xff broken", "latin1"), "image/jpeg"],
  ] as const)("reports %s", async (code, bytes, mime) => {
    await expect(readFile(bytes, mime, local)).rejects.toMatchObject({ code });
  });

  it("reports too many pages and blank pages", async () => {
    const long = await samplePdf(["x"], 51);
    await expect(readFile(long, "application/pdf", local)).rejects.toMatchObject({
      code: "too_many_pages",
    });
    const silent = { readImage: async () => "" };
    await expect(readFile(await samplePhoto([" "]), "image/jpeg", silent)).rejects.toMatchObject({
      code: "no_text",
    });
  });

  it("reports a password", async () => {
    // A minimal encrypted PDF: the user password is not empty, so it cannot be opened.
    const { lockedPdf } = await import("./locked-pdf.ts");
    await expect(readFile(lockedPdf(), "application/pdf", local)).rejects.toMatchObject({
      code: "password_protected",
    });
  });
});

describe("checking what the model says", () => {
  const page = {
    number: 1,
    text: "Bill Date: 28/12/2026\nDue Date: 15/01/2027\nRs 1,486",
    items: [],
  };
  const field = (extra: Partial<RawField>): RawField => ({
    key: "due_date",
    value: "2027-01-15",
    page: 1,
    snippet: "Due Date: 15/01/2027",
    confidence: 0.95,
    ...extra,
  });
  const check = (...fields: RawField[]) => checkFacts("electricity_bill", fields, [page]);

  it("keeps a fact that is on the page", () => {
    expect(check(field({}))[0]).toMatchObject({ confidence: 0.95, pageNumber: 1 });
  });

  it("distrusts a date that the quoted text does not contain", () => {
    expect(check(field({ value: "2027-02-15" }))[0]!.confidence).toBeLessThanOrEqual(0.3);
  });

  it("distrusts a quote that is not in the document", () => {
    const [fact] = check(field({ value: "2027-03-01", snippet: "Pay by 01/03/2027" }));
    expect(fact).toMatchObject({ snippet: null, pageNumber: null });
    expect(fact!.confidence).toBeLessThanOrEqual(0.3);
  });

  it("drops invalid values and unknown keys", () => {
    expect(check(field({ value: "2027-02-31" }), field({ key: "password" }))).toEqual([]);
  });

  it("distrusts a due date before the bill date", () => {
    const facts = check(
      field({ key: "bill_date", value: "2027-01-15", snippet: "Due Date: 15/01/2027" }),
      field({ value: "2026-12-28", snippet: "Bill Date: 28/12/2026" }),
    );
    expect(facts.map((f) => f.confidence)).toEqual([0.3, 0.3]);
  });
});
