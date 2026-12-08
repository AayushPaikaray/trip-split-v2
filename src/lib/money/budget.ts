import type { ISODate, Member } from "@/lib/types";
import { daysBetweenInclusive } from "@/lib/trip/dates";

export type BudgetState = "on_track" | "watch" | "over";

export interface BudgetInput {
  budgetMinor: number;
  tripStart: ISODate;
  tripEnd: ISODate;
  today: ISODate;
  closed: boolean;
  member: Pick<Member, "active_from" | "active_until">;
  /** Member's own shares, split by is_fixed_cost. */
  consumedFixedMinor: number;
  consumedVariableMinor: number;
}

export interface BudgetStatus {
  allowanceMinor: number;
  spentMinor: number;
  projectedMinor: number;
  /** spent as a whole percentage of the allowance (not capped at 100). */
  pct: number;
  state: BudgetState;
}

/** round_half_up(a × b / c) on non-negative integers. */
function mulDivRound(a: number, b: number, c: number): number {
  return Math.floor((2 * a * b + c) / (2 * c));
}

const minDate = (a: ISODate, b: ISODate) => (a < b ? a : b);
const maxDate = (a: ISODate, b: ISODate) => (a > b ? a : b);

/** Days of the trip inside the member's active window. */
export function memberTripDays(
  member: Pick<Member, "active_from" | "active_until">,
  tripStart: ISODate,
  tripEnd: ISODate,
): number {
  const from = maxDate(tripStart, member.active_from);
  const to = member.active_until === null ? tripEnd : minDate(tripEnd, member.active_until);
  return daysBetweenInclusive(from, to);
}

export function budgetStatus(input: BudgetInput): BudgetStatus {
  const { budgetMinor, tripStart, tripEnd, today, closed, member } = input;
  const tripDays = Math.max(1, daysBetweenInclusive(tripStart, tripEnd));
  const memberDays = memberTripDays(member, tripStart, tripEnd);
  const allowanceMinor = mulDivRound(budgetMinor, memberDays, tripDays);
  const elapsed = Math.max(1, memberTripDays(member, tripStart, minDate(today, tripEnd)));
  const spentMinor = input.consumedFixedMinor + input.consumedVariableMinor;
  const finished = closed || today > tripEnd || memberDays === 0;
  const projectedMinor = finished
    ? spentMinor
    : input.consumedFixedMinor + mulDivRound(input.consumedVariableMinor, memberDays, elapsed);
  const state: BudgetState =
    spentMinor > allowanceMinor ? "over" : projectedMinor > allowanceMinor ? "watch" : "on_track";
  const pct =
    allowanceMinor > 0 ? Math.round((spentMinor * 100) / allowanceMinor) : spentMinor > 0 ? 100 : 0;
  return { allowanceMinor, spentMinor, projectedMinor, pct, state };
}
