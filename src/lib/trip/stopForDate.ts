import type { ISODate, Stop } from "@/lib/types";
import { localDateOf } from "./dates";

/**
 * The stop the group was at on `date` (spec 5.8), or null.
 * 1. Latest stop in route order with local arrival ≤ date and local departure
 *    null or ≥ date.
 * 2. Otherwise the last stop in route order with arrival ≤ date.
 * 3. Otherwise null.
 */
export function stopForDate(
  stops: Pick<Stop, "id" | "position" | "arrive_at" | "depart_at">[],
  date: ISODate,
  timeZone: string,
): string | null {
  const arrived = [...stops]
    .sort((a, b) => a.position - b.position)
    .filter((s) => s.arrive_at !== null && localDateOf(s.arrive_at, timeZone) <= date);
  if (arrived.length === 0) return null;
  for (let i = arrived.length - 1; i >= 0; i--) {
    const s = arrived[i];
    if (s.depart_at === null || localDateOf(s.depart_at, timeZone) >= date) return s.id;
  }
  return arrived[arrived.length - 1].id;
}
