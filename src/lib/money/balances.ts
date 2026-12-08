import type {
  Expense,
  ExpenseShare,
  Member,
  MemberBalance,
  SettlementPayment,
} from "@/lib/types";

/** One row per member, ordered by seq. net = paid − consumed + sent − received. */
export function computeBalances(
  members: Pick<Member, "id" | "seq">[],
  expenses: Pick<Expense, "id" | "paid_by" | "amount_minor">[],
  shares: Pick<ExpenseShare, "expense_id" | "member_id" | "share_minor">[],
  payments: Pick<SettlementPayment, "from_member" | "to_member" | "amount_minor">[],
): MemberBalance[] {
  const rows = new Map<string, MemberBalance>();
  for (const m of [...members].sort((a, b) => a.seq - b.seq)) {
    rows.set(m.id, { memberId: m.id, paid: 0, consumed: 0, sent: 0, received: 0, net: 0 });
  }
  const expenseIds = new Set(expenses.map((e) => e.id));
  for (const e of expenses) {
    const r = rows.get(e.paid_by);
    if (r) r.paid += e.amount_minor;
  }
  for (const s of shares) {
    if (!expenseIds.has(s.expense_id)) continue;
    const r = rows.get(s.member_id);
    if (r) r.consumed += s.share_minor;
  }
  for (const p of payments) {
    const from = rows.get(p.from_member);
    const to = rows.get(p.to_member);
    if (from) from.sent += p.amount_minor;
    if (to) to.received += p.amount_minor;
  }
  const out = [...rows.values()];
  for (const r of out) r.net = r.paid - r.consumed + r.sent - r.received;
  return out;
}
