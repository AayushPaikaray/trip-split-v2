import { describe, expect, it } from "vitest";
import type { Expense, ExpenseShare, SettlementPayment, Transfer } from "@/lib/types";
import { computeBalances } from "./balances";
import { defaultParticipants, isEligible } from "./eligibility";
import { rawDebtPairCount, simplifyDebts, type NetEntry } from "./settle";
import { splitEqual, validateExact } from "./split";
import { mkMember, mulberry32, randInt, shuffle } from "./testutil";

const P = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `m${i + 1}`, seq: i + 1 }));

describe("splitEqual", () => {
  it("100 ÷ 3 → 34, 33, 33", () => {
    expect(splitEqual(100, P(3)).map((s) => s.share_minor)).toEqual([34, 33, 33]);
    expect(splitEqual(10000, P(3)).map((s) => s.share_minor)).toEqual([3334, 3333, 3333]);
    expect(splitEqual(100000, P(3)).map((s) => s.share_minor)).toEqual([33334, 33333, 33333]);
  });
  it("rejects splits that would leave someone a 0 share", () => {
    expect(() => splitEqual(1, P(3))).toThrow();
    expect(() => splitEqual(2, P(3))).toThrow();
    expect(() => splitEqual(100, [])).toThrow();
    expect(splitEqual(3, P(3)).map((s) => s.share_minor)).toEqual([1, 1, 1]);
  });
  it("gives the remainder to the lowest seq regardless of input order", () => {
    const out = splitEqual(101, [
      { id: "c", seq: 9 },
      { id: "a", seq: 2 },
      { id: "b", seq: 5 },
    ]);
    expect(out).toEqual([
      { member_id: "a", share_minor: 34 },
      { member_id: "b", share_minor: 34 },
      { member_id: "c", share_minor: 33 },
    ]);
  });
  it("property: Σ shares = amount and max − min ≤ 1", () => {
    const rnd = mulberry32(42);
    for (let i = 0; i < 2000; i++) {
      const n = randInt(rnd, 1, 25);
      const amount = randInt(rnd, n, 1_000_000_000);
      const shares = splitEqual(amount, shuffle(rnd, P(n))).map((s) => s.share_minor);
      expect(shares.length).toBe(n);
      expect(shares.reduce((a, b) => a + b, 0)).toBe(amount);
      expect(Math.max(...shares) - Math.min(...shares)).toBeLessThanOrEqual(1);
      expect([...shares].sort((a, b) => b - a)).toEqual(shares); // larger shares first by seq
    }
  });
});

describe("validateExact", () => {
  const rows = (...v: number[]) => v.map((share_minor, i) => ({ member_id: `m${i + 1}`, share_minor }));
  it("under", () => expect(validateExact(1000, rows(300, 300))).toEqual({ ok: false, diff: 400 }));
  it("over", () => expect(validateExact(1000, rows(700, 400))).toEqual({ ok: false, diff: -100 }));
  it("exact, zero rows dropped", () => {
    expect(validateExact(1000, rows(600, 0, 400))).toEqual({
      ok: true,
      shares: [
        { member_id: "m1", share_minor: 600 },
        { member_id: "m3", share_minor: 400 },
      ],
    });
  });
  it("rejects negative shares even when the sum matches", () => {
    expect(validateExact(1000, rows(1200, -200)).ok).toBe(false);
  });
});

describe("eligibility", () => {
  const m = { active_from: "2026-12-04", active_until: "2026-12-06" };
  it("window is inclusive on both ends", () => {
    expect(isEligible(m, "2026-12-03")).toBe(false);
    expect(isEligible(m, "2026-12-04")).toBe(true);
    expect(isEligible(m, "2026-12-06")).toBe(true);
    expect(isEligible(m, "2026-12-07")).toBe(false);
  });
  it("open-ended", () => {
    expect(isEligible({ active_from: "2026-12-04", active_until: null }, "2027-01-01")).toBe(true);
  });
  it("defaultParticipants: eligible, ordered by seq", () => {
    const members = [
      mkMember("c", 3, "2026-12-01"),
      mkMember("d", 4, "2026-12-04"),
      mkMember("a", 1, "2026-12-01"),
      mkMember("b", 2, "2026-12-01", "2026-12-02"),
    ];
    expect(defaultParticipants(members, "2026-12-03").map((x) => x.id)).toEqual(["a", "c"]);
    expect(defaultParticipants(members, "2026-12-04").map((x) => x.id)).toEqual(["a", "c", "d"]);
    expect(defaultParticipants(members, "2026-12-02").map((x) => x.id)).toEqual(["a", "b", "c"]);
  });
});

const exp = (id: string, paid_by: string, amount_minor: number) =>
  ({ id, paid_by, amount_minor }) as Expense;
const sh = (expense_id: string, member_id: string, share_minor: number) =>
  ({ expense_id, member_id, share_minor }) as ExpenseShare;
const pay = (from_member: string, to_member: string, amount_minor: number) =>
  ({ from_member, to_member, amount_minor }) as SettlementPayment;

describe("computeBalances", () => {
  const members = [mkMember("b", 2), mkMember("a", 1), mkMember("c", 3)];
  it("payer inside the split: own share is consumed, not owed", () => {
    const b = computeBalances(
      members,
      [exp("e1", "a", 900)],
      [sh("e1", "a", 300), sh("e1", "b", 300), sh("e1", "c", 300)],
      [],
    );
    expect(b.map((x) => x.memberId)).toEqual(["a", "b", "c"]);
    expect(b[0]).toEqual({ memberId: "a", paid: 900, consumed: 300, sent: 0, received: 0, net: 600 });
    expect(b.map((x) => x.net)).toEqual([600, -300, -300]);
  });
  it("payer outside the split", () => {
    const b = computeBalances(members, [exp("e1", "a", 900)], [sh("e1", "b", 450), sh("e1", "c", 450)], []);
    expect(b.map((x) => x.net)).toEqual([900, -450, -450]);
  });
  it("payments applied; Σ net = 0", () => {
    const b = computeBalances(
      members,
      [exp("e1", "a", 900)],
      [sh("e1", "a", 300), sh("e1", "b", 300), sh("e1", "c", 300)],
      [pay("b", "a", 300), pay("c", "a", 100)],
    );
    expect(b.map((x) => x.net)).toEqual([200, 0, -200]);
    expect(b[0].received).toBe(400);
    expect(b[1].sent).toBe(300);
    expect(b.reduce((s, x) => s + x.net, 0)).toBe(0);
  });
});

const N = (...nets: number[]): NetEntry[] =>
  nets.map((net, i) => ({ memberId: `m${String(i + 1).padStart(2, "0")}`, seq: i + 1, net }));

function applyTransfers(nets: NetEntry[], transfers: Transfer[]): number[] {
  const left = new Map(nets.map((n) => [n.memberId, n.net]));
  for (const t of transfers) {
    expect(t.amount).toBeGreaterThan(0);
    expect(left.get(t.from)!).toBeLessThan(0);
    left.set(t.from, left.get(t.from)! + t.amount);
    left.set(t.to, left.get(t.to)! - t.amount);
  }
  return [...left.values()];
}

describe("simplifyDebts", () => {
  it("A→B→C→A cycle of equal amounts → no transfers", () => {
    const members = [mkMember("a", 1), mkMember("b", 2), mkMember("c", 3)];
    const b = computeBalances(
      members,
      [exp("e1", "a", 500), exp("e2", "b", 500), exp("e3", "c", 500)],
      [sh("e1", "b", 500), sh("e2", "c", 500), sh("e3", "a", 500)],
      [],
    );
    expect(simplifyDebts(b.map((x, i) => ({ memberId: x.memberId, seq: i + 1, net: x.net })))).toEqual([]);
  });
  it("all zero / empty → empty", () => {
    expect(simplifyDebts(N(0, 0, 0))).toEqual([]);
    expect(simplifyDebts([])).toEqual([]);
  });
  it("two independent pairs → 2 transfers", () => {
    expect(simplifyDebts(N(-500, 500, -300, 300))).toEqual([
      { from: "m01", to: "m02", amount: 500 },
      { from: "m03", to: "m04", amount: 300 },
    ]);
  });
  it("finds zero-sum subgroups where plain greedy would use more transfers", () => {
    // Groups {−10, +6, +4} and {−7, −2, +9}: optimal 4; global greedy gives 5.
    const nets = N(-10, 6, 4, -7, -2, 9);
    const out = simplifyDebts(nets);
    expect(out.length).toBe(4);
    expect(applyTransfers(nets, out).every((v) => v === 0)).toBe(true);
  });
  it("simple one-creditor case", () => {
    expect(simplifyDebts(N(490000, -170000, -290000, -30000))).toEqual([
      { from: "m02", to: "m01", amount: 170000 },
      { from: "m03", to: "m01", amount: 290000 },
      { from: "m04", to: "m01", amount: 30000 },
    ]);
  });
  it("13+ members falls back to greedy with ≤ n − 1 transfers", () => {
    const rnd = mulberry32(7);
    for (let round = 0; round < 50; round++) {
      const n = randInt(rnd, 13, 30);
      const vals = Array.from({ length: n - 1 }, () => randInt(rnd, -100000, 100000) || 1);
      vals.push(-vals.reduce((a, b) => a + b, 0));
      const nets = N(...vals);
      const out = simplifyDebts(nets);
      expect(out.length).toBeLessThanOrEqual(n - 1);
      expect(applyTransfers(nets, out).every((v) => v === 0)).toBe(true);
    }
  });
  it("deterministic on shuffled input, sorted by from.seq then to.seq", () => {
    const rnd = mulberry32(99);
    for (const nets of [N(-10, 6, 4, -7, -2, 9), N(5, -5, 5, -5, 0, 3, -1, -2), N(...Array.from({ length: 15 }, (_, i) => (i === 14 ? -105 : i + 1)))]) {
      const base = simplifyDebts(nets);
      const seq = new Map(nets.map((n) => [n.memberId, n.seq]));
      for (let i = 1; i < base.length; i++) {
        const a = base[i - 1];
        const b = base[i];
        const ord = seq.get(a.from)! - seq.get(b.from)! || seq.get(a.to)! - seq.get(b.to)!;
        expect(ord).toBeLessThan(0);
      }
      for (let i = 0; i < 20; i++) expect(simplifyDebts(shuffle(rnd, nets))).toEqual(base);
    }
  });
  it("property: transfers zero every net, and stay within k − 1", () => {
    const rnd = mulberry32(2026);
    for (let round = 0; round < 400; round++) {
      const n = randInt(rnd, 2, 12);
      const vals = Array.from({ length: n - 1 }, () => randInt(rnd, -5, 5) * randInt(rnd, 1, 50000));
      vals.push(-vals.reduce((a, b) => a + b, 0));
      const nets = N(...vals);
      const out = simplifyDebts(nets);
      const k = vals.filter((v) => v !== 0).length;
      expect(out.length).toBeLessThanOrEqual(Math.max(0, k - 1));
      expect(applyTransfers(nets, out).every((v) => v === 0)).toBe(true);
    }
  });
  it("property: matches brute-force minimum for small groups", () => {
    // Minimum transfers = k − (max number of disjoint zero-sum subsets).
    const maxGroups = (vals: number[]): number => {
      const k = vals.length;
      const memo = new Map<number, number>();
      const go = (mask: number): number => {
        if (mask === 0) return 0;
        if (memo.has(mask)) return memo.get(mask)!;
        const low = mask & -mask;
        let best = -Infinity;
        // enumerate subsets of mask containing its lowest bit
        const restMask = mask ^ low;
        for (let sub = restMask; ; sub = (sub - 1) & restMask) {
          const group = sub | low;
          let s = 0;
          for (let b = 0; b < k; b++) if (group & (1 << b)) s += vals[b];
          if (s === 0) best = Math.max(best, 1 + go(mask ^ group));
          if (sub === 0) break;
        }
        memo.set(mask, best);
        return best;
      };
      return go((1 << k) - 1);
    };
    const rnd = mulberry32(555);
    for (let round = 0; round < 200; round++) {
      const n = randInt(rnd, 2, 8);
      const vals = Array.from({ length: n - 1 }, () => randInt(rnd, -6, 6) || 1);
      const last = -vals.reduce((a, b) => a + b, 0);
      if (last !== 0) vals.push(last);
      const out = simplifyDebts(N(...vals));
      expect(out.length).toBe(vals.length - maxGroups(vals));
    }
  });
});

describe("rawDebtPairCount", () => {
  it("counts distinct debtor → payer pairs, ignoring own shares", () => {
    expect(
      rawDebtPairCount(
        [exp("e1", "a", 900), exp("e2", "a", 300), exp("e3", "b", 100)],
        [sh("e1", "a", 300), sh("e1", "b", 300), sh("e1", "c", 300), sh("e2", "b", 300), sh("e3", "a", 100)],
      ),
    ).toBe(3);
  });
});
