"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { MemberAvatar } from "@/components/common";
import { useTrip } from "@/components/trip/TripProvider";
import { BudgetBar, useBudgets } from "@/components/balances/BudgetBar";
import { SettlementList } from "@/components/balances/SettlementList";
import { formatMoney } from "@/lib/currency";
import { cn } from "@/lib/utils";

export default function BalancesPage() {
  const t = useTrip();
  const budgets = useBudgets();
  const [open, setOpen] = useState<string | null>(null);
  const mine = t.balances.find((b) => b.memberId === t.me!.id);
  const net = mine?.net ?? 0;
  const maxAbs = Math.max(1, ...t.balances.map((b) => Math.abs(b.net)));
  const sorted = [...t.balances].sort((a, b) => b.net - a.net);
  const myBudget = budgets.get(t.me!.id);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="flex flex-col gap-4">
        <section
          className={cn(
            "rounded-2xl p-5 text-white shadow-sm",
            net > 0 ? "bg-success" : net < 0 ? "bg-destructive" : "brand-gradient",
          )}
        >
          <p className="text-sm text-white/85">
            {net > 0 ? "You are owed" : net < 0 ? "You owe" : "You're settled up"}
          </p>
          <p className="money font-heading text-4xl font-extrabold">
            {formatMoney(Math.abs(net), t.currency)}
          </p>
          {mine && (
            <p className="money mt-1 text-xs text-white/80">
              Paid {formatMoney(mine.paid, t.currency)} · your share {formatMoney(mine.consumed, t.currency)}
            </p>
          )}
        </section>

        {myBudget && (
          <section className="rounded-2xl border bg-card p-4 shadow-sm">
            <BudgetBar member={t.me!} status={myBudget} />
            {t.isAdmin && t.members.length > 1 && (
              <div className="mt-4 flex flex-col gap-3 border-t pt-3">
                <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  Everyone&apos;s budget
                </p>
                {t.members
                  .filter((m) => m.id !== t.me!.id)
                  .map((m) => {
                    const s = budgets.get(m.id);
                    return s ? <BudgetBar key={m.id} member={m} status={s} compact /> : null;
                  })}
              </div>
            )}
          </section>
        )}

        <section className="rounded-2xl border bg-card p-4 shadow-sm" data-tour="balances">
          <h2 className="mb-1 font-heading font-semibold">Everyone&apos;s balance</h2>
          <p className="mb-3 text-xs text-muted-foreground">
            What each person paid minus their share of the expenses they were part of.
          </p>
          <ul className="flex flex-col">
            {sorted.map((b) => {
              const m = t.memberById.get(b.memberId);
              const width = `${(Math.abs(b.net) / maxAbs) * 50}%`;
              const expanded = open === b.memberId;
              return (
                <li key={b.memberId} className="border-b last:border-b-0">
                  <button
                    className="flex w-full items-center gap-3 py-2.5 text-left"
                    aria-expanded={expanded}
                    onClick={() => setOpen(expanded ? null : b.memberId)}
                  >
                    <MemberAvatar member={m} size="sm" />
                    <span className="w-20 shrink-0 truncate text-sm font-medium sm:w-28">
                      {m?.display_name}
                      {b.memberId === t.me!.id && <span className="text-muted-foreground"> (you)</span>}
                    </span>
                    <span className="relative h-2.5 flex-1 rounded-full bg-muted" aria-hidden>
                      <span className="absolute inset-y-0 left-1/2 w-px bg-border" />
                      {b.net !== 0 && (
                        <span
                          className={cn(
                            "absolute inset-y-0 rounded-full",
                            b.net > 0 ? "left-1/2 bg-success" : "right-1/2 bg-destructive",
                          )}
                          style={{ width }}
                        />
                      )}
                    </span>
                    <span
                      className={cn(
                        "money w-28 shrink-0 text-right text-sm font-semibold",
                        b.net > 0 ? "text-success" : b.net < 0 ? "text-destructive" : "text-muted-foreground",
                      )}
                    >
                      {b.net > 0
                        ? `gets ${formatMoney(b.net, t.currency)}`
                        : b.net < 0
                          ? `owes ${formatMoney(-b.net, t.currency)}`
                          : "settled"}
                    </span>
                    <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", expanded && "rotate-180")} />
                  </button>
                  {expanded && (
                    <dl className="money mb-3 grid grid-cols-2 gap-x-4 gap-y-1 rounded-xl bg-muted/50 p-3 text-sm">
                      <dt className="text-muted-foreground">Paid for the group</dt>
                      <dd className="text-right">{formatMoney(b.paid, t.currency)}</dd>
                      <dt className="text-muted-foreground">Own share of expenses</dt>
                      <dd className="text-right">− {formatMoney(b.consumed, t.currency)}</dd>
                      {(b.sent > 0 || b.received > 0) && (
                        <>
                          <dt className="text-muted-foreground">Settlement paid</dt>
                          <dd className="text-right">+ {formatMoney(b.sent, t.currency)}</dd>
                          <dt className="text-muted-foreground">Settlement received</dt>
                          <dd className="text-right">− {formatMoney(b.received, t.currency)}</dd>
                        </>
                      )}
                      <dt className="border-t pt-1 font-semibold">Net</dt>
                      <dd className="border-t pt-1 text-right font-semibold">
                        {b.net < 0 ? "− " : ""}
                        {formatMoney(Math.abs(b.net), t.currency)}
                      </dd>
                    </dl>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      <section className="h-fit rounded-2xl border bg-card p-4 shadow-sm">
        <h2 className="mb-1 font-heading font-semibold">Settle up</h2>
        <p className="mb-3 text-xs text-muted-foreground">
          {t.transfers.length > 0
            ? `${t.transfers.length} ${t.transfers.length === 1 ? "payment settles" : "payments settle"} everything. This is the fewest possible.`
            : "The fewest payments that clear every balance."}
        </p>
        <SettlementList />
      </section>
    </div>
  );
}
