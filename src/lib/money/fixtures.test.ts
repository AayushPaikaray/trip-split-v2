import { describe, expect, it } from "vitest";
import { byCategory, byDay, byStop, perPerson, totalSpend } from "./analytics";
import { computeBalances } from "./balances";
import { budgetStatus } from "./budget";
import { buildDemoFixture, buildPdfSampleFixture, FIXTURE_IDS as I, type TripFixture } from "./fixtures";
import { rawDebtPairCount, simplifyDebts } from "./settle";
import { validateExact } from "./split";

const DAY1 = "2026-12-01";

function settle(f: TripFixture) {
  const balances = computeBalances(f.members, f.expenses, f.shares, f.payments);
  const seq = new Map(f.members.map((m) => [m.id, m.seq]));
  const plan = simplifyDebts(
    balances.map((b) => ({ memberId: b.memberId, seq: seq.get(b.memberId)!, net: b.net })),
  );
  return { balances, plan };
}

function sharesSumToTotals(f: TripFixture) {
  for (const e of f.expenses) {
    const rows = f.shares.filter((s) => s.expense_id === e.id);
    expect(validateExact(e.amount_minor, rows).ok).toBe(true);
  }
}

describe("PDF sample scenario", () => {
  const f = buildPdfSampleFixture(DAY1);
  const { balances, plan } = settle(f);
  it("has three expenses whose shares sum exactly", () => {
    expect(f.expenses.length).toBe(3);
    sharesSumToTotals(f);
    expect(totalSpend(f.expenses)).toBe(1260000);
  });
  it("nets: Aman +4,900, Riya −1,700, Karan −2,900, Neha −300", () => {
    expect(balances.map((b) => [b.memberId, b.net])).toEqual([
      [I.aman, 490000],
      [I.riya, -170000],
      [I.karan, -290000],
      [I.neha, -30000],
    ]);
  });
  it("settlement: three payments to Aman", () => {
    expect(plan).toEqual([
      { from: I.riya, to: I.aman, amount: 170000 },
      { from: I.karan, to: I.aman, amount: 290000 },
      { from: I.neha, to: I.aman, amount: 30000 },
    ]);
  });
  it("day trend is zero-filled (Day 3 has no spend)", () => {
    const days = byDay(f.expenses, f.trip);
    expect(days.map((d) => d.amount)).toEqual([900000, 240000, 0, 120000]);
    expect(days.map((d) => d.dayNumber)).toEqual([1, 2, 3, 4]);
    expect(days[2].label).toBe("Day 3 · 3 Dec");
    expect(days[2].byCategory).toEqual({ stay: 0, food: 0, transport: 0, activities: 0, shopping: 0, other: 0 });
  });
});

describe("demo trip (SPEC 11.4)", () => {
  const f = buildDemoFixture(DAY1);
  const { balances, plan } = settle(f);

  it("shares sum to each expense; Amber Fort rounds 333.34 / 333.33 / 333.33", () => {
    sharesSumToTotals(f);
    expect(f.shares.filter((s) => s.expense_id === "e-4").map((s) => [s.member_id, s.share_minor])).toEqual([
      [I.aman, 33334],
      [I.riya, 33333],
      [I.karan, 33333],
    ]);
    // Neha (active from Day 4) has no share in anything before Day 4.
    const early = new Set(f.expenses.filter((e) => e.expense_date < f.members[3].active_from).map((e) => e.id));
    expect(f.shares.some((s) => s.member_id === I.neha && early.has(s.expense_id))).toBe(false);
  });

  it("paid / consumed / net table", () => {
    expect(balances).toEqual([
      { memberId: I.aman, paid: 1160000, consumed: 578334, sent: 0, received: 0, net: 581666 },
      { memberId: I.riya, paid: 330000, consumed: 618333, sent: 0, received: 0, net: -288333 },
      { memberId: I.karan, paid: 255000, consumed: 568333, sent: 0, received: 0, net: -313333 },
      { memberId: I.neha, paid: 185000, consumed: 165000, sent: 0, received: 0, net: 20000 },
    ]);
    expect(balances.reduce((s, b) => s + b.net, 0)).toBe(0);
    expect(perPerson(f.members, f.expenses, f.shares)).toEqual(
      balances.map(({ memberId, paid, consumed }) => ({ memberId, paid, consumed })),
    );
  });

  it("settlement in 3 payments", () => {
    expect(plan).toEqual([
      { from: I.riya, to: I.aman, amount: 268333 },
      { from: I.riya, to: I.neha, amount: 20000 },
      { from: I.karan, to: I.aman, amount: 313333 },
    ]);
    expect(rawDebtPairCount(f.expenses, f.shares)).toBe(12);
  });

  it("recorded payments shrink the remaining plan", () => {
    const paid = {
      ...f,
      payments: [
        {
          id: "p1",
          trip_id: f.trip.id,
          from_member: I.karan,
          to_member: I.aman,
          amount_minor: 313333,
          created_by: I.karan,
          paid_at: "2026-12-06T20:00:00+05:30",
        },
      ],
    };
    expect(settle(paid).plan).toEqual([
      { from: I.riya, to: I.aman, amount: 268333 },
      { from: I.riya, to: I.neha, amount: 20000 },
    ]);
  });

  it("total and category totals", () => {
    expect(totalSpend(f.expenses)).toBe(1930000);
    expect(byCategory(f.expenses)).toEqual([
      { category: "stay", amount: 900000 },
      { category: "food", amount: 425000 },
      { category: "transport", amount: 255000 },
      { category: "activities", amount: 260000 },
      { category: "shopping", amount: 90000 },
      { category: "other", amount: 0 },
    ]);
  });

  it("day totals", () => {
    const days = byDay(f.expenses, f.trip);
    expect(days.map((d) => d.amount)).toEqual([1035000, 240000, 100000, 120000, 275000, 160000]);
    expect(days.map((d) => d.date)).toEqual([
      "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06",
    ]);
    expect(days[0].label).toBe("Day 1 · 1 Dec");
    expect(days[0].byCategory.stay).toBe(900000);
    expect(days[0].byCategory.transport).toBe(135000);
    expect(days[4].byCategory).toMatchObject({ food: 185000, shopping: 90000 });
  });

  it("byDay starts at the trip start and covers pre-trip bookings", () => {
    const late = f.expenses.filter((e) => e.expense_date >= "2026-12-03");
    expect(byDay(late, f.trip).map((d) => d.amount)).toEqual([0, 0, 100000, 120000, 275000, 160000]);
    const pre = [{ ...f.expenses[0], expense_date: "2026-11-29" }];
    const rows = byDay(pre, f.trip);
    expect(rows.map((d) => d.dayNumber)).toEqual([-1]);
    expect(rows[0].label).toBe("Pre-trip · 29 Nov");
    expect(byDay([], f.trip)).toEqual([]);
  });

  it("byStop: Jaipur 13,750 · Ajmer 1,200 · Pushkar 2,750 · Udaipur 1,600", () => {
    expect(byStop(f.expenses, f.stops)).toEqual([
      { stopId: I.delhi, name: "Delhi", amount: 0 },
      { stopId: I.jaipur, name: "Jaipur", amount: 1375000 },
      { stopId: I.ajmer, name: "Ajmer", amount: 120000 },
      { stopId: I.pushkar, name: "Pushkar", amount: 275000 },
      { stopId: I.udaipur, name: "Udaipur", amount: 160000 },
    ]);
  });

  it("byStop: deleted stop → Unassigned, listed last", () => {
    const withoutAjmer = f.stops.filter((s) => s.id !== I.ajmer);
    // DB sets stop_id to null on delete; a dangling id is treated the same way.
    const nulled = f.expenses.map((e) => (e.stop_id === I.ajmer ? { ...e, stop_id: null } : e));
    for (const expenses of [nulled, f.expenses]) {
      const rows = byStop(expenses, [...withoutAjmer].reverse());
      expect(rows.map((r) => r.name)).toEqual(["Delhi", "Jaipur", "Pushkar", "Udaipur", "Unassigned"]);
      expect(rows[4]).toEqual({ stopId: null, name: "Unassigned", amount: 120000 });
    }
  });

  it("budget bars for the demo on Day 6", () => {
    const status = (memberId: string) => {
      const member = f.members.find((m) => m.id === memberId)!;
      const fixedIds = new Set(f.expenses.filter((e) => e.is_fixed_cost).map((e) => e.id));
      const own = f.shares.filter((s) => s.member_id === memberId);
      const fixed = own.filter((s) => fixedIds.has(s.expense_id)).reduce((a, s) => a + s.share_minor, 0);
      const variable = own.filter((s) => !fixedIds.has(s.expense_id)).reduce((a, s) => a + s.share_minor, 0);
      return budgetStatus({
        budgetMinor: f.trip.budget_per_person_minor!,
        tripStart: f.trip.start_date,
        tripEnd: f.trip.end_date,
        today: f.trip.end_date,
        closed: false,
        member,
        consumedFixedMinor: fixed,
        consumedVariableMinor: variable,
      });
    };
    expect(status(I.aman)).toEqual({
      allowanceMinor: 800000, spentMinor: 578334, projectedMinor: 578334, pct: 72, state: "on_track",
    });
    expect(status(I.neha)).toEqual({
      allowanceMinor: 400000, spentMinor: 165000, projectedMinor: 165000, pct: 41, state: "on_track",
    });
  });
});
