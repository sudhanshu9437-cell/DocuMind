/** Calendar dates are ISO strings such as "2027-01-15", so time zones cannot shift them. */

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_NAMES =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";

function toIso(year: number, month: number, day: number): string | null {
  const fullYear = year < 100 ? year + 2000 : year;
  if (fullYear < 1900 || fullYear > 2200) return null;
  const date = new Date(Date.UTC(fullYear, month - 1, day));
  const real = date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return real ? date.toISOString().slice(0, 10) : null;
}

export function isIsoDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return Boolean(m) && toIso(Number(m![1]), Number(m![2]), Number(m![3])) === value;
}

const DATE_PATTERNS: [RegExp, (m: RegExpExecArray) => string | null][] = [
  // 2027-01-15
  [
    /(?<!\d)(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/g,
    (m) => toIso(Number(m[1]), Number(m[2]), Number(m[3])),
  ],
  // 15/01/2027, 15-01-27. India writes the day first.
  [
    /(?<![\d/.-])(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?![\d/-])/g,
    (m) => toIso(Number(m[3]), Number(m[2]), Number(m[1])),
  ],
  // 15 Jan 2027, 15th January, 2027, 15-JAN-2027
  [
    new RegExp(
      `(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?[\\s.-]*(${MONTH_NAMES})[\\s.,'-]*(\\d{4}|\\d{2})(?!\\d)`,
      "gi",
    ),
    (m) => toIso(Number(m[3]), monthNumber(m[2]!), Number(m[1])),
  ],
  // January 15, 2027
  [
    new RegExp(`\\b(${MONTH_NAMES})[\\s.]+(\\d{1,2})(?:st|nd|rd|th)?[\\s,]+(\\d{4})(?!\\d)`, "gi"),
    (m) => toIso(Number(m[3]), monthNumber(m[1]!), Number(m[2])),
  ],
];
const monthNumber = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;

/** Finds real dates in text, in the order they appear. */
export function findDates(text: string): { iso: string; raw: string; index: number }[] {
  const found: { iso: string; raw: string; index: number }[] = [];
  for (const [pattern, convert] of DATE_PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      const iso = convert(match as RegExpExecArray);
      const overlaps = found.some(
        (f) => match.index < f.index + f.raw.length && f.index < match.index + match[0].length,
      );
      if (iso && !overlaps) found.push({ iso, raw: match[0], index: match.index });
    }
  }
  return found.sort((a, b) => a.index - b.index);
}

/**
 * The first date in an answer that is still ahead, or null. Hindi and Odia month names are not
 * read. Then a date from the quoted sources counts if its day and year are in the answer.
 */
export function upcomingDate(answer: string, quotes: string[], today: string): string | null {
  const numbers = answer
    .replace(/[\u0966-\u096f]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/[\u0b66-\u0b6f]/g, (d) => String(d.charCodeAt(0) - 0x0b66))
    .match(/\d+/g)
    ?.map(Number);
  let dates = findDates(answer).map((d) => d.iso);
  if (dates.length === 0) {
    dates = quotes
      .flatMap((quote) => findDates(quote).map((d) => d.iso))
      .filter((iso) => {
        const [year, , day] = iso.split("-").map(Number);
        return numbers?.includes(year!) && numbers.includes(day!);
      });
  }
  return dates.find((iso) => iso > today) ?? null;
}

/** "15 Jan 2027" */
export function formatDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  const name = MONTHS[month! - 1]!;
  return `${day} ${name[0]!.toUpperCase()}${name.slice(1)} ${year}`;
}

export function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Adds months and keeps the last valid day: 31 Jan + 1 month = 28 Feb. */
export function addMonths(iso: string, months: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year!, month! - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year!, month! - 1 + months, Math.min(day!, lastDay)))
    .toISOString()
    .slice(0, 10);
}

function partsIn(timeZone: string, date: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  return Object.fromEntries(parts.map((p) => [p.type, p.value])) as Record<string, string>;
}

/** The calendar date in a time zone at a given moment. */
export function dateIn(timeZone: string, now = new Date()): string {
  const p = partsIn(timeZone, now);
  return `${p.year}-${p.month}-${p.day}`;
}

/** The moment when a clock in the time zone shows this date and hour. */
export function zonedTime(iso: string, hour: number, timeZone: string): Date {
  const wanted = Date.parse(`${iso}T${String(hour).padStart(2, "0")}:00:00Z`);
  let guess = wanted;
  // The second pass corrects guesses that landed on the other side of a clock change.
  for (let i = 0; i < 2; i++) {
    const p = partsIn(timeZone, new Date(guess));
    const shown = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`);
    guess += wanted - shown;
  }
  return new Date(guess);
}
