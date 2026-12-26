import { describe, expect, it } from "vitest";
import {
  addMonths,
  dateIn,
  detectFileType,
  findDates,
  isIsoDate,
  findGovernmentIds,
  isAadhaar,
  maskGovernmentIds,
  maskToLast4,
  maskValue,
  revealNumbers,
  nextDueDate,
  nextReminderAt,
  normalizeAmount,
  reminderTitle,
  zonedTime,
  upcomingDate,
} from "../src/index.ts";

describe("dates", () => {
  it.each([
    ["Due 15/01/2027", "2027-01-15"],
    ["15-1-27", "2027-01-15"],
    ["15.01.2027", "2027-01-15"],
    ["2027-01-15", "2027-01-15"],
    ["15 Jan 2027", "2027-01-15"],
    ["15th January, 2027", "2027-01-15"],
    ["15-JAN-2027", "2027-01-15"],
    ["January 15, 2027", "2027-01-15"],
  ])("reads %s", (text, iso) => {
    expect(findDates(text).map((d) => d.iso)).toEqual([iso]);
  });

  it.each(["31/02/2027", "15/13/2027", "SH/2026/00987654", "1,486.00", "9876543210", "May 5"])(
    "does not see a date in %s",
    (text) => expect(findDates(text)).toEqual([]),
  );

  it("checks calendar dates", () => {
    expect(isIsoDate("2028-02-29")).toBe(true);
    expect(isIsoDate("2027-02-29")).toBe(false);
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(nextDueDate("2027-11-30", "quarterly")).toBe("2028-02-29");
  });

  it("knows the local date and hour, also when clocks change", () => {
    expect(dateIn("Asia/Kolkata", new Date("2027-01-14T20:00:00Z"))).toBe("2027-01-15");
    expect(zonedTime("2027-01-15", 9, "Asia/Kolkata").toISOString()).toBe(
      "2027-01-15T03:30:00.000Z",
    );
    expect(zonedTime("2027-01-15", 9, "Europe/London").getUTCHours()).toBe(9);
    expect(zonedTime("2027-07-15", 9, "Europe/London").getUTCHours()).toBe(8);
    expect(zonedTime("2027-03-28", 9, "Europe/London").getUTCHours()).toBe(8);
  });
});

describe("nextReminderAt", () => {
  const at = (now: string, extra = {}) =>
    nextReminderAt({
      dueOn: "2027-01-31",
      timezone: "Asia/Kolkata",
      now: new Date(now),
      ...extra,
    })?.toISOString() ?? null;

  it("plans 30, 7 and 1 days before at 09:00 local time", () => {
    expect(at("2026-12-01T00:00:00Z")).toBe("2027-01-01T03:30:00.000Z");
    expect(at("2027-01-01T03:30:00Z")).toBe("2027-01-24T03:30:00.000Z");
    expect(at("2027-01-24T03:30:00Z")).toBe("2027-01-30T03:30:00.000Z");
  });

  it("sends one right away when it is almost too late, and none afterwards", () => {
    expect(at("2027-01-30T10:00:00Z")).toBe("2027-01-30T10:00:00.000Z");
    expect(at("2027-01-30T10:00:00Z", { alreadySent: true })).toBeNull();
    expect(at("2027-02-01T10:00:00Z")).toBeNull();
  });
});

describe("masking", () => {
  it("hides government numbers and keeps the length", () => {
    const text = "Aadhaar: 2345 6789 0123, 234567890123, PAN ABCDE1234F, due 15/01/2027, Rs 1,486";
    const masked = maskGovernmentIds(text);
    expect(masked).toBe(
      "Aadhaar: •••• •••• 0123, ••••••••0123, PAN ••••••234F, due 15/01/2027, Rs 1,486",
    );
    expect(masked).toHaveLength(text.length);
  });

  it("hides passport and voter numbers only where they are named", () => {
    expect(maskGovernmentIds("Passport A1234567")).toBe("Passport ••••4567");
    expect(maskGovernmentIds("Invoice A1234567")).toBe("Invoice A1234567");
    expect(maskGovernmentIds("Voter ID ABC1234567")).toBe("Voter ID ••••••4567");
  });

  it("hides a known number however it is written", () => {
    expect(maskValue("No SH/2026/00987654 or SH 2026 00987654", "SH202600987654")).toBe(
      "No ••/••••/••••7654 or •• •••• ••••7654",
    );
    expect(maskToLast4("SH/2026/00987654")).toBe("•••• 7654");
    expect(maskToLast4("•••• •••• 4821")).toBe("•••• 4821");
    expect(maskToLast4("12345")).toBe("•••• 45");
  });
});

it("recognises files by their first bytes", () => {
  const bytes = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));
  expect(detectFileType(bytes("%PDF-1.7"))).toBe("application/pdf");
  expect(detectFileType(bytes("\xff\xd8\xff\xe0"))).toBe("image/jpeg");
  expect(detectFileType(bytes("\x89PNG\r\n\x1a\n"))).toBe("image/png");
  expect(detectFileType(bytes("\0\0\0\x18ftypheic"))).toBe("heic");
  expect(detectFileType(bytes("<html>"))).toBeNull();
});

it("normalises amounts", () => {
  expect(normalizeAmount("Rs. 1,486.00")).toBe("1486");
  expect(normalizeAmount("₹5,00,000/-")).toBe("500000");
  expect(normalizeAmount("1486.5")).toBe("1486.5");
  expect(normalizeAmount("about 500")).toBeNull();
});

it("suggests reminders only for dates that need action", () => {
  expect(reminderTitle("electricity_bill", "due_date", "Due date")).toBe(
    "Pay the electricity bill",
  );
  expect(reminderTitle("electricity_bill", "bill_date", "Bill date")).toBeNull();
  expect(reminderTitle("other", "date_1", "Last date to apply")).toBe("Last date to apply");
  expect(reminderTitle("other", "date_1", "Issue date")).toBeNull();
});

describe("upcomingDate", () => {
  const today = "2026-12-24";
  it.each([
    ["Due date: 15 Jan 2027.", [], "2027-01-15"],
    ["It started on 1 Jan 2026 and ends on 31 Dec 2026.", [], "2026-12-31"],
    ["It ended on 1 Jan 2026.", [], null],
    ["The amount is 1,486.", ["Due Date: 15/01/2027"], null],
    ["यह 31 मार्च 2027 को खत्म होगा।", ["Valid until 31/03/2027"], "2027-03-31"],
    ["ଏହା ୩୧ ମାର୍ଚ୍ଚ ୨୦୨୭ ରେ ଶେଷ ହେବ।", ["Valid until 31/03/2027"], "2027-03-31"],
  ])("finds the date in %j", (answer, quotes, expected) => {
    expect(upcomingDate(answer, quotes, today)).toBe(expected);
  });
});

describe("full ID numbers", () => {
  it("knows an Aadhaar number by its check digit or by the words around it", () => {
    expect(isAadhaar("2345 6789 0124")).toBe(true);
    expect(isAadhaar("2345 6789 0125")).toBe(false);
    expect(findGovernmentIds("Consumer Number: 4012 3344 4821")).toEqual([]);
    expect(findGovernmentIds("Card 4111 1111 1111 1111, Aadhaar")).toEqual([]);
    expect(findGovernmentIds("PAN ABCPS1234F")).toMatchObject([
      { kind: "pan", value: "ABCPS1234F" },
    ]);
  });
  it("puts them back only where it is clear which one is meant", () => {
    const text = "PAN •••• 234F and ••••••234F, Aadhaar •••• •••• 0124.";
    expect(revealNumbers(text, ["ABCPS1234F", "2345 6789 0124"])).toBe(
      "PAN ABCPS1234F and ABCPS1234F, Aadhaar 2345 6789 0124.",
    );
    expect(revealNumbers("•••• 234F", ["ABCPS1234F", "ZZZPS1234F"])).toBe("•••• 234F");
    expect(revealNumbers("•••• 234F", [])).toBe("•••• 234F");
  });
});
