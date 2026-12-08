import {
  EXPENSE_CATS,
  type Expense,
  type ExpenseCat,
  type ExpenseShare,
  type ISODate,
  type Member,
  type Stop,
  type Trip,
} from "@/lib/types";
import { addDays, dayNumber, formatShortDate } from "@/lib/trip/dates";

export interface PersonSpend {
  memberId: string;
  paid: number;
  consumed: number;
}
export interface CategorySpend {
  category: ExpenseCat;
  amount: number;
}
export interface DaySpend {
  date: ISODate;
  dayNumber: number;
  label: string;
  amount: number;
  byCategory: Record<ExpenseCat, number>;
}
export interface StopSpend {
  stopId: string | null;
  name: string;
  amount: number;
}

function zeroCats(): Record<ExpenseCat, number> {
  return { stay: 0, food: 0, transport: 0, activities: 0, shopping: 0, other: 0 };
}

export function totalSpend(expenses: Pick<Expense, "amount_minor">[]): number {
  return expenses.reduce((s, e) => s + e.amount_minor, 0);
}

/** Paid and consumed per member, ordered by seq. */
export function perPerson(
  members: Pick<Member, "id" | "seq">[],
  expenses: Pick<Expense, "id" | "paid_by" | "amount_minor">[],
  shares: Pick<ExpenseShare, "expense_id" | "member_id" | "share_minor">[],
): PersonSpend[] {
  const rows = new Map<string, PersonSpend>();
  for (const m of [...members].sort((a, b) => a.seq - b.seq)) {
    rows.set(m.id, { memberId: m.id, paid: 0, consumed: 0 });
  }
  const ids = new Set(expenses.map((e) => e.id));
  for (const e of expenses) {
    const r = rows.get(e.paid_by);
    if (r) r.paid += e.amount_minor;
  }
  for (const s of shares) {
    const r = rows.get(s.member_id);
    if (r && ids.has(s.expense_id)) r.consumed += s.share_minor;
  }
  return [...rows.values()];
}

/** All six categories in EXPENSE_CATS order, zero-filled. */
export function byCategory(
  expenses: Pick<Expense, "category" | "amount_minor">[],
): CategorySpend[] {
  const totals = zeroCats();
  for (const e of expenses) totals[e.category] += e.amount_minor;
  return EXPENSE_CATS.map((category) => ({ category, amount: totals[category] }));
}

/**
 * One row per day from min(trip.start_date, first expense date) to the last
 * expense date, zero-filled. Empty when there are no expenses.
 */
export function byDay(
  expenses: Pick<Expense, "expense_date" | "amount_minor" | "category">[],
  trip: Pick<Trip, "start_date">,
): DaySpend[] {
  if (expenses.length === 0) return [];
  let first = trip.start_date;
  let last = expenses[0].expense_date;
  for (const e of expenses) {
    if (e.expense_date < first) first = e.expense_date;
    if (e.expense_date > last) last = e.expense_date;
  }
  const rows = new Map<ISODate, DaySpend>();
  for (let d = first; d <= last; d = addDays(d, 1)) {
    const n = dayNumber(trip.start_date, d);
    const short = formatShortDate(d);
    rows.set(d, {
      date: d,
      dayNumber: n,
      label: n >= 1 ? `Day ${n} · ${short}` : `Pre-trip · ${short}`,
      amount: 0,
      byCategory: zeroCats(),
    });
  }
  for (const e of expenses) {
    const r = rows.get(e.expense_date);
    if (!r) continue;
    r.amount += e.amount_minor;
    r.byCategory[e.category] += e.amount_minor;
  }
  return [...rows.values()];
}

/**
 * Spend per stop in route order (every stop, zero-filled), with an
 * "Unassigned" row (stopId null) last only when it is non-zero. Expenses
 * pointing at a stop that no longer exists count as unassigned.
 */
export function byStop(
  expenses: Pick<Expense, "stop_id" | "amount_minor">[],
  stops: Pick<Stop, "id" | "name" | "position">[],
): StopSpend[] {
  const rows = new Map<string, StopSpend>();
  for (const s of [...stops].sort((a, b) => a.position - b.position)) {
    rows.set(s.id, { stopId: s.id, name: s.name, amount: 0 });
  }
  let unassigned = 0;
  for (const e of expenses) {
    const r = e.stop_id === null ? undefined : rows.get(e.stop_id);
    if (r) r.amount += e.amount_minor;
    else unassigned += e.amount_minor;
  }
  const out = [...rows.values()];
  if (unassigned !== 0) out.push({ stopId: null, name: "Unassigned", amount: unassigned });
  return out;
}
