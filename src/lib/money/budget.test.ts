import { describe, expect, it } from "vitest";
import { budgetStatus, type BudgetInput } from "./budget";

const base: BudgetInput = {
  budgetMinor: 800000,
  tripStart: "2026-12-01",
  tripEnd: "2026-12-06",
  today: "2026-12-03",
  closed: false,
  member: { active_from: "2026-12-01", active_until: null },
  consumedFixedMinor: 0,
  consumedVariableMinor: 0,
};

describe("budgetStatus", () => {
  it("full-trip member on track", () => {
    expect(budgetStatus({ ...base, consumedFixedMinor: 300000, consumedVariableMinor: 100000 })).toEqual({
      allowanceMinor: 800000, spentMinor: 400000, projectedMinor: 500000, pct: 50, state: "on_track",
    });
  });
  it("watch: projected over, spent under", () => {
    expect(budgetStatus({ ...base, consumedFixedMinor: 300000, consumedVariableMinor: 300000 })).toEqual({
      allowanceMinor: 800000, spentMinor: 600000, projectedMinor: 900000, pct: 75, state: "watch",
    });
  });
  it("over: spent above the allowance", () => {
    const s = budgetStatus({ ...base, consumedFixedMinor: 300000, consumedVariableMinor: 600000 });
    expect(s.state).toBe("over");
    expect(s.pct).toBe(113);
  });
  it("late joiner gets a prorated allowance", () => {
    const s = budgetStatus({
      ...base,
      today: "2026-12-04",
      member: { active_from: "2026-12-04", active_until: null },
      consumedVariableMinor: 100000,
    });
    // 3 of 6 days → 4,000; elapsed 1 of 3 → projected 3,000.
    expect(s).toEqual({
      allowanceMinor: 400000, spentMinor: 100000, projectedMinor: 300000, pct: 25, state: "on_track",
    });
  });
  it("early leaver: window clipped by active_until; allowance rounds half up", () => {
    const s = budgetStatus({
      ...base,
      budgetMinor: 100001,
      today: "2026-12-06",
      member: { active_from: "2026-12-01", active_until: "2026-12-03" },
      consumedVariableMinor: 30000,
    });
    expect(s.allowanceMinor).toBe(50001); // 50000.5 → 50001
    expect(s.projectedMinor).toBe(30000);
  });
  it("fixed costs are not extrapolated", () => {
    const s = budgetStatus({ ...base, today: "2026-12-02", consumedFixedMinor: 300000, consumedVariableMinor: 0 });
    expect(s.projectedMinor).toBe(300000);
    const t = budgetStatus({ ...base, today: "2026-12-02", consumedFixedMinor: 300000, consumedVariableMinor: 50000 });
    expect(t.projectedMinor).toBe(300000 + 150000);
  });
  it("day 1 (elapsed = 1), and before the member's window (elapsed floors at 1)", () => {
    expect(budgetStatus({ ...base, today: "2026-12-01", consumedVariableMinor: 100000 }).projectedMinor).toBe(600000);
    expect(budgetStatus({ ...base, today: "2026-11-20", consumedVariableMinor: 100000 }).projectedMinor).toBe(600000);
  });
  it("after trip end or when closed, projected = spent", () => {
    const after = budgetStatus({ ...base, today: "2026-12-09", consumedFixedMinor: 300000, consumedVariableMinor: 100000 });
    expect(after.projectedMinor).toBe(400000);
    const closed = budgetStatus({ ...base, closed: true, consumedFixedMinor: 300000, consumedVariableMinor: 300000 });
    expect(closed.projectedMinor).toBe(600000);
    expect(closed.state).toBe("on_track");
  });
});
