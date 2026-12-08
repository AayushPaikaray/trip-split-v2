import type {
  Expense,
  ExpenseCat,
  ExpenseShare,
  ISODate,
  Member,
  SettlementPayment,
  Stop,
  Transfer,
  TravelMode,
  Trip,
} from "@/lib/types";
import { byCategory, byDay, byStop, perPerson, totalSpend } from "@/lib/money/analytics";
import { computeBalances } from "@/lib/money/balances";
import { memberTripDays } from "@/lib/money/budget";
import { rawDebtPairCount, simplifyDebts } from "@/lib/money/settle";
import { daysBetweenInclusive } from "./dates";

export type WrappedCard =
  | {
      kind: "cover";
      tripName: string;
      startDate: ISODate;
      endDate: ISODate;
      stopCount: number;
      travellerCount: number;
      dayCount: number;
      closed: boolean;
    }
  | {
      kind: "total";
      totalMinor: number;
      /** total ÷ Σ members' active trip days, rounded half up. */
      perPersonPerDayMinor: number;
      personDays: number;
      expenseCount: number;
    }
  | {
      kind: "distance";
      totalKm: number;
      /** Distinct leg modes in order of first use. */
      modes: TravelMode[];
      costPerKmMinor: number;
    }
  | {
      kind: "biggestDay";
      date: ISODate;
      dayNumber: number;
      amountMinor: number;
      topExpenseId: string;
      topExpenseTitle: string;
      topExpenseAmountMinor: number;
    }
  | { kind: "topCategory"; category: ExpenseCat; amountMinor: number; pct: number }
  | { kind: "priciestStop"; stopId: string; name: string; amountMinor: number }
  | { kind: "banker"; memberId: string; name: string; paidMinor: number }
  | {
      kind: "feather";
      memberId: string;
      name: string;
      consumedMinor: number;
      activeDays: number;
      perDayMinor: number;
    }
  | {
      kind: "biggestExpense";
      expenseId: string;
      title: string;
      amountMinor: number;
      category: ExpenseCat;
      date: ISODate;
      paidBy: string;
      paidByName: string;
    }
  | {
      kind: "settled";
      /** Recorded payments + transfers still outstanding. */
      paymentCount: number;
      /** Distinct debtor → payer pairs before simplification. */
      rawDebtCount: number;
      paidCount: number;
      remaining: Transfer[];
    };

export type WrappedCardKind = WrappedCard["kind"];

export interface WrappedInput {
  trip: Trip;
  members: Member[];
  stops: Stop[];
  expenses: Expense[];
  shares: ExpenseShare[];
  payments: SettlementPayment[];
  /** Sum of leg distances; null/undefined when coordinates are missing. */
  totalDistanceKm?: number | null;
}

const roundDiv = (a: number, b: number) => Math.floor((2 * a + b) / (2 * b));

/** Largest expense; ties → earliest created, then id. */
function largest(expenses: Expense[]): Expense | null {
  let best: Expense | null = null;
  for (const e of expenses) {
    if (
      best === null ||
      e.amount_minor > best.amount_minor ||
      (e.amount_minor === best.amount_minor &&
        (e.created_at < best.created_at || (e.created_at === best.created_at && e.id < best.id)))
    ) {
      best = e;
    }
  }
  return best;
}

/** Ordered Trip Wrapped cards (spec 11.8). Cards without data are omitted. */
export function buildWrapped(input: WrappedInput): WrappedCard[] {
  const { trip, stops, expenses, shares, payments } = input;
  const members = [...input.members].sort((a, b) => a.seq - b.seq);
  const nameOf = new Map(members.map((m) => [m.id, m.display_name]));
  const cards: WrappedCard[] = [];
  const total = totalSpend(expenses);

  cards.push({
    kind: "cover",
    tripName: trip.name,
    startDate: trip.start_date,
    endDate: trip.end_date,
    stopCount: stops.length,
    travellerCount: members.length,
    dayCount: daysBetweenInclusive(trip.start_date, trip.end_date),
    closed: trip.status === "closed",
  });

  const activeDays = new Map(
    members.map((m) => [m.id, memberTripDays(m, trip.start_date, trip.end_date)]),
  );
  const personDays = [...activeDays.values()].reduce((s, d) => s + d, 0);

  if (total > 0) {
    cards.push({
      kind: "total",
      totalMinor: total,
      perPersonPerDayMinor: personDays > 0 ? roundDiv(total, personDays) : total,
      personDays,
      expenseCount: expenses.length,
    });
  }

  const km = input.totalDistanceKm;
  if (typeof km === "number" && Number.isFinite(km) && km > 0) {
    const ordered = [...stops].sort((a, b) => a.position - b.position);
    const modes: TravelMode[] = [];
    for (const s of ordered.slice(1)) {
      if (!modes.includes(s.mode_from_prev)) modes.push(s.mode_from_prev);
    }
    cards.push({
      kind: "distance",
      totalKm: km,
      modes,
      costPerKmMinor: Math.round(total / km),
    });
  }

  if (total > 0) {
    // Biggest day; ties → earliest.
    let day = null as ReturnType<typeof byDay>[number] | null;
    for (const d of byDay(expenses, trip)) if (day === null || d.amount > day.amount) day = d;
    if (day !== null) {
      const date = day.date;
      const top = largest(expenses.filter((e) => e.expense_date === date));
      if (top) {
        cards.push({
          kind: "biggestDay",
          date,
          dayNumber: day.dayNumber,
          amountMinor: day.amount,
          topExpenseId: top.id,
          topExpenseTitle: top.title,
          topExpenseAmountMinor: top.amount_minor,
        });
      }
    }

    // Top category; ties → EXPENSE_CATS order.
    let cat = null as ReturnType<typeof byCategory>[number] | null;
    for (const c of byCategory(expenses)) if (cat === null || c.amount > cat.amount) cat = c;
    if (cat !== null && cat.amount > 0) {
      cards.push({
        kind: "topCategory",
        category: cat.category,
        amountMinor: cat.amount,
        pct: Math.round((cat.amount * 100) / total),
      });
    }

    // Priciest stop; ties → route order. Unassigned never wins.
    let stop = null as ReturnType<typeof byStop>[number] | null;
    for (const s of byStop(expenses, stops)) {
      if (s.stopId !== null && s.amount > 0 && (stop === null || s.amount > stop.amount)) stop = s;
    }
    if (stop !== null && stop.stopId !== null) {
      cards.push({ kind: "priciestStop", stopId: stop.stopId, name: stop.name, amountMinor: stop.amount });
    }

    // perPerson is seq-ordered, so strict comparisons break ties by seq.
    const people = perPerson(members, expenses, shares);
    let banker = null as (typeof people)[number] | null;
    for (const p of people) if (banker === null || p.paid > banker.paid) banker = p;
    if (banker !== null && banker.paid > 0) {
      cards.push({
        kind: "banker",
        memberId: banker.memberId,
        name: nameOf.get(banker.memberId) ?? "",
        paidMinor: banker.paid,
      });
    }

    let feather = null as { p: (typeof people)[number]; days: number } | null;
    for (const p of people) {
      const days = activeDays.get(p.memberId) ?? 0;
      if (days <= 0) continue;
      // consumed/days < best.consumed/best.days, compared without division.
      if (feather === null || p.consumed * feather.days < feather.p.consumed * days) {
        feather = { p, days };
      }
    }
    if (feather !== null && people.length > 1) {
      cards.push({
        kind: "feather",
        memberId: feather.p.memberId,
        name: nameOf.get(feather.p.memberId) ?? "",
        consumedMinor: feather.p.consumed,
        activeDays: feather.days,
        perDayMinor: roundDiv(feather.p.consumed, feather.days),
      });
    }

    const big = largest(expenses);
    if (big) {
      cards.push({
        kind: "biggestExpense",
        expenseId: big.id,
        title: big.title,
        amountMinor: big.amount_minor,
        category: big.category,
        date: big.expense_date,
        paidBy: big.paid_by,
        paidByName: nameOf.get(big.paid_by) ?? "",
      });
    }

    const seqOf = new Map(members.map((m) => [m.id, m.seq]));
    const remaining = simplifyDebts(
      computeBalances(members, expenses, shares, payments).map((b) => ({
        memberId: b.memberId,
        seq: seqOf.get(b.memberId) ?? 0,
        net: b.net,
      })),
    );
    const paymentCount = payments.length + remaining.length;
    const rawDebtCount = rawDebtPairCount(expenses, shares);
    if (rawDebtCount > 0) {
      cards.push({
        kind: "settled",
        paymentCount,
        rawDebtCount,
        paidCount: payments.length,
        remaining,
      });
    }
  }

  return cards;
}
