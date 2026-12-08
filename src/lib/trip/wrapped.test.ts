import { describe, expect, it } from "vitest";
import { buildDemoFixture, FIXTURE_IDS as I } from "@/lib/money/fixtures";
import { buildWrapped, type WrappedCard } from "./wrapped";

const f = buildDemoFixture("2026-12-01");
const card = <K extends WrappedCard["kind"]>(cards: WrappedCard[], kind: K) =>
  cards.find((c) => c.kind === kind) as Extract<WrappedCard, { kind: K }> | undefined;

describe("buildWrapped", () => {
  it("demo fixture: every card, in order", () => {
    const cards = buildWrapped({ ...f, totalDistanceKm: 700 });
    expect(cards).toEqual([
      {
        kind: "cover", tripName: "Rajasthan Trip (demo)", startDate: "2026-12-01", endDate: "2026-12-06",
        stopCount: 5, travellerCount: 4, dayCount: 6, closed: false,
      },
      // 19,300.00 over 21 person-days (6 + 6 + 6 + 3) = 919.0476… → 919.05
      { kind: "total", totalMinor: 1930000, perPersonPerDayMinor: 91905, personDays: 21, expenseCount: 8 },
      { kind: "distance", totalKm: 700, modes: ["train", "car", "bus"], costPerKmMinor: 2757 },
      {
        kind: "biggestDay", date: "2026-12-01", dayNumber: 1, amountMinor: 1035000,
        topExpenseId: "e-1", topExpenseTitle: "Jaipur hotel", topExpenseAmountMinor: 900000,
      },
      { kind: "topCategory", category: "stay", amountMinor: 900000, pct: 47 },
      { kind: "priciestStop", stopId: I.jaipur, name: "Jaipur", amountMinor: 1375000 },
      { kind: "banker", memberId: I.aman, name: "Aman", paidMinor: 1160000 },
      { kind: "feather", memberId: I.neha, name: "Neha", consumedMinor: 165000, activeDays: 3, perDayMinor: 55000 },
      {
        kind: "biggestExpense", expenseId: "e-1", title: "Jaipur hotel", amountMinor: 900000,
        category: "stay", date: "2026-12-01", paidBy: I.aman, paidByName: "Aman",
      },
      {
        kind: "settled", paymentCount: 3, rawDebtCount: 12, paidCount: 0,
        remaining: [
          { from: I.riya, to: I.aman, amount: 268333 },
          { from: I.riya, to: I.neha, amount: 20000 },
          { from: I.karan, to: I.aman, amount: 313333 },
        ],
      },
    ]);
  });

  it("omits cards whose data is absent", () => {
    expect(buildWrapped(f).map((c) => c.kind)).not.toContain("distance");
    expect(buildWrapped({ ...f, totalDistanceKm: null }).map((c) => c.kind)).not.toContain("distance");
    const untagged = f.expenses.map((e) => ({ ...e, stop_id: null }));
    expect(buildWrapped({ ...f, expenses: untagged }).map((c) => c.kind)).not.toContain("priciestStop");
    const empty = buildWrapped({ ...f, expenses: [], shares: [], totalDistanceKm: 700 });
    expect(empty.map((c) => c.kind)).toEqual(["cover", "distance"]);
    expect(card(empty, "distance")?.costPerKmMinor).toBe(0);
  });

  it("recorded payments count toward 'settled in N'", () => {
    const payments = [
      {
        id: "p1", trip_id: f.trip.id, from_member: I.karan, to_member: I.aman, amount_minor: 313333,
        created_by: I.karan, paid_at: "2026-12-06T20:00:00+05:30",
      },
    ];
    const s = card(buildWrapped({ ...f, payments }), "settled")!;
    expect(s.paymentCount).toBe(3);
    expect(s.paidCount).toBe(1);
    expect(s.remaining.length).toBe(2);
  });

  it("ties break by seq (members), route order (stops), category order, earliest day", () => {
    const [aman, riya] = f.members;
    const members = [riya, aman]; // shuffled input
    const e = (id: string, paid_by: string, date: string, category: "food" | "stay", stop_id: string) => ({
      ...f.expenses[0], id, title: id, paid_by, expense_date: date, category, stop_id,
      amount_minor: 1000, is_fixed_cost: false, created_at: `${date}T10:00:00+05:30`,
    });
    const expenses = [
      e("x2", riya.id, "2026-12-02", "food", I.udaipur),
      e("x1", aman.id, "2026-12-01", "stay", I.jaipur),
    ];
    const shares = expenses.flatMap((x) =>
      [aman.id, riya.id].map((member_id) => ({
        expense_id: x.id, trip_id: f.trip.id, member_id, share_minor: 500, is_override: false,
      })),
    );
    const cards = buildWrapped({ ...f, members, expenses, shares });
    expect(card(cards, "banker")?.memberId).toBe(aman.id);
    expect(card(cards, "feather")?.memberId).toBe(aman.id);
    expect(card(cards, "priciestStop")?.stopId).toBe(I.jaipur);
    expect(card(cards, "topCategory")).toMatchObject({ category: "stay", pct: 50 });
    expect(card(cards, "biggestDay")).toMatchObject({ date: "2026-12-01", topExpenseId: "x1" });
    expect(card(cards, "biggestExpense")?.expenseId).toBe("x1");
    // Everyone is square: nothing left to pay, but two raw debts existed.
    expect(card(cards, "settled")).toMatchObject({ paymentCount: 0, rawDebtCount: 2, remaining: [] });
  });
});
