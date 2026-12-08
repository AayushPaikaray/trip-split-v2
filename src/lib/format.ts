import type { ExpenseCat, TravelMode } from "./types";

export const CATEGORY_LABEL: Record<ExpenseCat, string> = {
  stay: "Stay",
  food: "Food",
  transport: "Transport",
  activities: "Activities",
  shopping: "Shopping",
  other: "Other",
};

export const CATEGORY_COLOR: Record<ExpenseCat, string> = {
  stay: "var(--cat-stay)",
  food: "var(--cat-food)",
  transport: "var(--cat-transport)",
  activities: "var(--cat-activities)",
  shopping: "var(--cat-shopping)",
  other: "var(--cat-other)",
};

export const MODE_LABEL: Record<TravelMode, string> = {
  car: "Car / cab",
  bus: "Bus",
  train: "Train",
  flight: "Flight",
  bike: "Bike",
  walk: "Walk",
};

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

/** "2026-12-04" → "4 Dec" */
export function shortDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

/** "2026-12-04" → "Fri 4 Dec" */
export function weekdayDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

export function dateRange(start: string, end: string): string {
  const [ys, ms] = start.split("-");
  const [ye, me] = end.split("-");
  if (ys === ye && ms === me) {
    return `${Number(start.split("-")[2])}–${shortDate(end)}`;
  }
  return `${shortDate(start)} – ${shortDate(end)}`;
}

/** Timestamp → "4 Dec, 6:12 pm" in the given zone. */
export function dateTimeIn(iso: string, timeZone: string): string {
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone,
  });
}

export function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.round(diff / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return `${d} d ago`;
}

/**
 * Converts between a timestamp and the value of <input type="datetime-local">,
 * interpreting the wall-clock time in the trip's time zone.
 */
export function toLocalInput(iso: string | null, timeZone: string): string {
  if (!iso) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${g("year")}-${g("month")}-${g("day")}T${g("hour")}:${g("minute")}`;
}

export function fromLocalInput(value: string, timeZone: string): string | null {
  if (!value) return null;
  // Find the UTC instant whose wall-clock time in `timeZone` equals `value`.
  const guess = new Date(`${value}:00Z`).getTime();
  const shown = toLocalInput(new Date(guess).toISOString(), timeZone);
  const offset = new Date(`${shown}:00Z`).getTime() - guess;
  return new Date(guess - offset).toISOString();
}
