import type { Expense, ExpenseShare, Transfer } from "@/lib/types";

export interface NetEntry {
  memberId: string;
  seq: number;
  net: number;
}

const EXACT_LIMIT = 12;

function bySeq(a: NetEntry, b: NetEntry): number {
  return a.seq - b.seq || (a.memberId < b.memberId ? -1 : a.memberId > b.memberId ? 1 : 0);
}

/** Split into the maximum number of zero-sum groups (bitmask DP). */
function zeroSumGroups(items: NetEntry[]): NetEntry[][] {
  const k = items.length;
  const size = 1 << k;
  const sum = new Float64Array(size);
  const dp = new Int8Array(size);
  const parent = new Int8Array(size);
  for (let mask = 1; mask < size; mask++) {
    const low = mask & -mask;
    sum[mask] = sum[mask ^ low] + items[31 - Math.clz32(low)].net;
    let best = -1;
    let bestBit = 0;
    for (let b = 0; b < k; b++) {
      if (!(mask & (1 << b))) continue;
      const v = dp[mask ^ (1 << b)];
      if (v > best) {
        best = v;
        bestBit = b;
      }
    }
    dp[mask] = best + (sum[mask] === 0 ? 1 : 0);
    parent[mask] = bestBit;
  }
  const groups: NetEntry[][] = [];
  let current: NetEntry[] = [];
  let mask = size - 1;
  while (mask !== 0) {
    const b = parent[mask];
    current.push(items[b]);
    mask ^= 1 << b;
    if (mask === 0 || sum[mask] === 0) {
      groups.push(current);
      current = [];
    }
  }
  return groups;
}

interface Side {
  id: string;
  seq: number;
  amt: number;
}

function top(list: Side[]): number {
  let best = 0;
  for (let i = 1; i < list.length; i++) {
    const a = list[i];
    const b = list[best];
    if (a.amt > b.amt || (a.amt === b.amt && (a.seq < b.seq || (a.seq === b.seq && a.id < b.id)))) {
      best = i;
    }
  }
  return best;
}

function greedy(group: NetEntry[]): (Transfer & { fromSeq: number; toSeq: number })[] {
  const debtors: Side[] = [];
  const creditors: Side[] = [];
  for (const g of group) {
    if (g.net < 0) debtors.push({ id: g.memberId, seq: g.seq, amt: -g.net });
    else if (g.net > 0) creditors.push({ id: g.memberId, seq: g.seq, amt: g.net });
  }
  const out: (Transfer & { fromSeq: number; toSeq: number })[] = [];
  while (debtors.length > 0 && creditors.length > 0) {
    const di = top(debtors);
    const ci = top(creditors);
    const d = debtors[di];
    const c = creditors[ci];
    const amount = Math.min(d.amt, c.amt);
    out.push({ from: d.id, to: c.id, amount, fromSeq: d.seq, toSeq: c.seq });
    d.amt -= amount;
    c.amt -= amount;
    if (d.amt === 0) debtors.splice(di, 1);
    if (c.amt === 0) creditors.splice(ci, 1);
  }
  return out;
}

/**
 * Minimum-transfer settlement plan (spec 5.4). Exact minimum for up to 12
 * non-zero members, greedy beyond that. Output sorted by from.seq, to.seq.
 */
export function simplifyDebts(nets: NetEntry[]): Transfer[] {
  const items = nets.filter((n) => n.net !== 0).sort(bySeq);
  if (items.length === 0) return [];
  const groups = items.length <= EXACT_LIMIT ? zeroSumGroups(items) : [items];
  return groups
    .flatMap(greedy)
    .sort(
      (a, b) =>
        a.fromSeq - b.fromSeq ||
        a.toSeq - b.toSeq ||
        (a.from < b.from ? -1 : a.from > b.from ? 1 : 0) ||
        (a.to < b.to ? -1 : a.to > b.to ? 1 : 0),
    )
    .map(({ from, to, amount }) => ({ from, to, amount }));
}

/** Distinct (debtor → payer) pairs before simplification. */
export function rawDebtPairCount(
  expenses: Pick<Expense, "id" | "paid_by">[],
  shares: Pick<ExpenseShare, "expense_id" | "member_id" | "share_minor">[],
): number {
  const payer = new Map(expenses.map((e) => [e.id, e.paid_by]));
  const pairs = new Set<string>();
  for (const s of shares) {
    const p = payer.get(s.expense_id);
    if (p === undefined || p === s.member_id || s.share_minor <= 0) continue;
    pairs.add(`${s.member_id}\u0000${p}`);
  }
  return pairs.size;
}
