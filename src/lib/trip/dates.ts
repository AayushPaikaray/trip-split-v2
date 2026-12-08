import type { ISODate, ISODateTime } from "@/lib/types";

const MS_DAY = 86_400_000;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

function toUtc(date: ISODate): number {
  const [y, m, d] = date.slice(0, 10).split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function fromUtc(ms: number): ISODate {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Calendar date of an instant in the given IANA timezone. */
export function localDateOf(iso: ISODateTime | Date, timeZone: string): ISODate {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export function todayInTz(timeZone: string, now: Date = new Date()): ISODate {
  return localDateOf(now, timeZone);
}

export function addDays(date: ISODate, n: number): ISODate {
  return fromUtc(toUtc(date) + n * MS_DAY);
}

/** Signed whole days from a to b (b − a). */
export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((toUtc(b) - toUtc(a)) / MS_DAY);
}

/** Inclusive day count; 0 when b is before a. */
export function daysBetweenInclusive(a: ISODate, b: ISODate): number {
  return Math.max(0, diffDays(a, b) + 1);
}

/** Day N = date − tripStart + 1 (can be ≤ 0 for pre-trip dates). */
export function dayNumber(tripStart: ISODate, date: ISODate): number {
  return diffDays(tripStart, date) + 1;
}

/** "Fri 4 Dec" */
export function formatDayLabel(date: ISODate): string {
  const d = new Date(toUtc(date));
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** "4 Dec" */
export function formatShortDate(date: ISODate): string {
  const d = new Date(toUtc(date));
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
