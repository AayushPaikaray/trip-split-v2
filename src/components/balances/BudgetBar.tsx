"use client";

import { useMemo } from "react";
import { useTrip } from "@/components/trip/TripProvider";
import { formatMoneyCompact } from "@/lib/currency";
import { budgetStatus, type BudgetStatus } from "@/lib/money";
import { todayInTz } from "@/lib/trip/dates";
import type { Member } from "@/lib/types";
import { cn } from "@/lib/utils";

const STATE_LABEL = { on_track: "On track", watch: "Projected to go over", over: "Over budget" } as const;
const STATE_COLOR = {
  on_track: "bg-success",
  watch: "bg-brand",
  over: "bg-destructive",
} as const;
const STATE_TEXT = {
  on_track: "text-success",
  watch: "text-brand-foreground dark:text-brand",
  over: "text-destructive",
} as const;

/** Budget status for every member; empty when the trip has no budget. */
export function useBudgets(): Map<string, BudgetStatus> {
  const t = useTrip();
  return useMemo(() => {
    const out = new Map<string, BudgetStatus>();
    const budget = t.trip.budget_per_person_minor;
    if (!budget) return out;
    const fixedIds = new Set(t.expenses.filter((e) => e.is_fixed_cost).map((e) => e.id));
    const today = todayInTz(t.trip.timezone);
    for (const m of t.members) {
      let fixed = 0;
      let variable = 0;
      for (const s of t.shares) {
        if (s.member_id !== m.id) continue;
        if (fixedIds.has(s.expense_id)) fixed += s.share_minor;
        else variable += s.share_minor;
      }
      out.set(
        m.id,
        budgetStatus({
          budgetMinor: budget,
          tripStart: t.trip.start_date,
          tripEnd: t.trip.end_date,
          today,
          closed: t.isClosed,
          member: m,
          consumedFixedMinor: fixed,
          consumedVariableMinor: variable,
        }),
      );
    }
    return out;
  }, [t.trip, t.members, t.expenses, t.shares, t.isClosed]);
}

export function BudgetBar({
  member,
  status,
  compact,
}: {
  member: Member;
  status: BudgetStatus;
  compact?: boolean;
}) {
  const t = useTrip();
  const scale = Math.max(status.allowanceMinor, status.projectedMinor, status.spentMinor, 1);
  const spentPct = Math.min(100, (status.spentMinor / scale) * 100);
  const projPct = Math.min(100, (status.projectedMinor / scale) * 100);
  const allowPct = Math.min(100, (status.allowanceMinor / scale) * 100);
  const fmt = (n: number) => formatMoneyCompact(n, t.currency);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className={cn("font-medium", compact && "truncate")}>
          {compact ? member.display_name : "Your budget"}
        </span>
        <span className={cn("shrink-0 text-xs font-semibold", STATE_TEXT[status.state])}>
          {STATE_LABEL[status.state]}
        </span>
      </div>
      <div
        className="relative h-2.5 overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={`${fmt(status.spentMinor)} spent of ${fmt(status.allowanceMinor)} budget, projected ${fmt(status.projectedMinor)}`}
      >
        {status.projectedMinor > status.spentMinor && (
          <span
            className={cn("absolute inset-y-0 left-0 opacity-30", STATE_COLOR[status.state])}
            style={{ width: `${projPct}%` }}
          />
        )}
        <span
          className={cn("absolute inset-y-0 left-0 rounded-full", STATE_COLOR[status.state])}
          style={{ width: `${spentPct}%` }}
        />
        {allowPct < 100 && (
          <span className="absolute inset-y-0 w-0.5 bg-foreground" style={{ left: `${allowPct}%` }} />
        )}
      </div>
      <p className="money text-xs text-muted-foreground">
        {fmt(status.spentMinor)} of {fmt(status.allowanceMinor)}
        {status.projectedMinor !== status.spentMinor && ` · projected ${fmt(status.projectedMinor)}`}
      </p>
    </div>
  );
}
