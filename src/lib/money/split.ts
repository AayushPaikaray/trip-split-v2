export interface ShareRow {
  member_id: string;
  share_minor: number;
}

/**
 * Equal split. base = floor(amount / n); the first `r` participants by seq
 * get base + 1. Returned in seq order; sums to amountMinor exactly.
 */
export function splitEqual(
  amountMinor: number,
  participants: { id: string; seq: number }[],
): ShareRow[] {
  const n = participants.length;
  if (n === 0) throw new Error("At least one participant is required");
  if (!Number.isSafeInteger(amountMinor) || amountMinor < n) {
    throw new Error("Amount is too small to split among the participants");
  }
  const sorted = [...participants].sort(
    (a, b) => a.seq - b.seq || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const base = Math.floor(amountMinor / n);
  const r = amountMinor - base * n;
  return sorted.map((p, i) => ({ member_id: p.id, share_minor: base + (i < r ? 1 : 0) }));
}

export type ExactResult =
  | { ok: true; shares: ShareRow[] }
  | { ok: false; diff: number };

/**
 * Exact split check. diff = amount − sum (positive = left to assign,
 * negative = over). Zero rows are dropped from the ok result. Negative or
 * non-integer shares, or no non-zero share, are never ok.
 */
export function validateExact(amountMinor: number, shares: ShareRow[]): ExactResult {
  const sum = shares.reduce((s, r) => s + r.share_minor, 0);
  const diff = amountMinor - sum;
  const valid = shares.every((r) => Number.isInteger(r.share_minor) && r.share_minor >= 0);
  const nonZero = shares.filter((r) => r.share_minor !== 0);
  if (diff !== 0 || !valid || nonZero.length === 0) return { ok: false, diff };
  return { ok: true, shares: nonZero };
}
