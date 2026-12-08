"use client";

import { useMemo } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChartPie, Lock, Share2, Sparkles } from "lucide-react";
import { EmptyState, MemberAvatar } from "@/components/common";
import { Button } from "@/components/ui/button";
import { useTrip } from "@/components/trip/TripProvider";
import { useExpenseSheet } from "@/components/expenses/ExpenseSheetHost";
import { BudgetBar, useBudgets } from "@/components/balances/BudgetBar";
import { SettlementList } from "@/components/balances/SettlementList";
import { currencyExponent, formatMoney, formatMoneyCompact } from "@/lib/currency";
import { CATEGORY_COLOR, CATEGORY_LABEL, dateRange } from "@/lib/format";
import { byCategory, byDay, byStop, perPerson, totalSpend } from "@/lib/money";
import { daysBetweenInclusive } from "@/lib/trip/dates";
import { EXPENSE_CATS } from "@/lib/types";
import { cn } from "@/lib/utils";

const tooltipStyle = {
  background: "var(--popover)",
  border: "1px solid var(--border)",
  borderRadius: 12,
  color: "var(--popover-foreground)",
  fontSize: 12,
};

export default function SummaryPage() {
  const t = useTrip();
  const { openNew } = useExpenseSheet();
  const budgets = useBudgets();
  const c = t.currency;
  const money = (n: number) => formatMoney(n, c);
  const compact = (n: number) => formatMoneyCompact(n, c);
  const unit = 10 ** currencyExponent(c);

  const total = useMemo(() => totalSpend(t.expenses), [t.expenses]);
  const people = useMemo(() => perPerson(t.members, t.expenses, t.shares), [t.members, t.expenses, t.shares]);
  const cats = useMemo(() => byCategory(t.expenses).filter((x) => x.amount > 0), [t.expenses]);
  const days = useMemo(() => byDay(t.expenses, t.trip), [t.expenses, t.trip]);
  const stops = useMemo(() => byStop(t.expenses, t.stops).filter((s) => s.amount > 0), [t.expenses, t.stops]);

  const tripDays = daysBetweenInclusive(t.trip.start_date, t.trip.end_date);
  const myShare = people.find((p) => p.memberId === t.me!.id)?.consumed ?? 0;
  const maxStop = Math.max(1, ...stops.map((s) => s.amount));

  const dayData = days.map((d) => ({
    name: d.dayNumber > 0 ? `D${d.dayNumber}` : d.label.split(" · ")[1] ?? d.label,
    label: d.label,
    ...Object.fromEntries(EXPENSE_CATS.map((k) => [k, d.byCategory[k] / unit])),
  }));
  const personData = people.map((p) => ({
    name: t.memberById.get(p.memberId)?.display_name ?? "?",
    Paid: p.paid / unit,
    "Own share": p.consumed / unit,
  }));
  // Charts plot major units; formatters convert back to minor for display.
  const fromMajor = (v: number) => compact(Math.round(v * unit));

  async function shareSummary() {
    const name = (id: string) => t.memberById.get(id)?.display_name ?? "?";
    const lines = [
      `${t.trip.name} · ${dateRange(t.trip.start_date, t.trip.end_date)}`,
      `Total spent: ${money(total)}`,
      "",
      "Each person's share:",
      ...people.map((p) => `• ${name(p.memberId)}: ${money(p.consumed)} (paid ${money(p.paid)})`),
      "",
      t.transfers.length ? "To settle up:" : "Everyone is settled up.",
      ...t.transfers.map((x) => `• ${name(x.from)} pays ${name(x.to)} ${money(x.amount)}`),
      "",
      `via TripSplit ${window.location.origin}`,
    ];
    const text = lines.join("\n");
    try {
      if (navigator.share) await navigator.share({ title: t.trip.name, text });
      else {
        await navigator.clipboard.writeText(text);
        toast.success("Summary copied. Paste it into your group chat.");
      }
    } catch {
      /* dismissed */
    }
  }

  if (t.expenses.length === 0) {
    return (
      <EmptyState
        icon={ChartPie}
        title="No spending to summarise yet"
        body="Charts, per-person totals and the payment plan appear once expenses are added."
        action={
          t.canWrite ? (
            <Button className="h-11 px-4" onClick={() => openNew()}>
              Add an expense
            </Button>
          ) : undefined
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-4" data-tour="summary">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 font-heading text-lg font-bold">
            {t.isClosed ? (
              <>
                <Lock className="size-4" /> Final summary
              </>
            ) : (
              "Summary so far"
            )}
          </h2>
          <p className="text-xs text-muted-foreground">
            {t.isClosed
              ? "The trip is closed. These numbers are final."
              : "Live numbers. The admin closes the trip from the People tab to finalise."}
          </p>
        </div>
        <Button variant="outline" size="lg" onClick={shareSummary}>
          <Share2 /> Share summary
        </Button>
      </div>

      <Link
        href={`/trip/${t.tripId}/wrapped`}
        className="brand-gradient flex items-center gap-3 rounded-2xl p-4 text-white shadow-sm"
        data-tour="wrapped"
      >
        <Sparkles className="size-6 shrink-0 text-[#ffc078]" />
        <span className="flex-1">
          <span className="block font-heading font-bold">Trip Wrapped</span>
          <span className="text-sm text-white/85">Your trip in a few shareable cards</span>
        </span>
        <span className="rounded-full bg-white/15 px-3 py-1.5 text-sm font-medium">View</span>
      </Link>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["Total trip cost", money(total)],
          ["Expenses", String(t.expenses.length)],
          ["Per day", money(Math.round(total / Math.max(1, tripDays)))],
          ["Your share", money(myShare)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-2xl border bg-card p-4 shadow-sm">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="money mt-1 font-heading text-xl font-bold sm:text-2xl">{value}</p>
          </div>
        ))}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Settlement plan" hint={
          t.transfers.length > 0
            ? `${t.transfers.length} ${t.transfers.length === 1 ? "payment settles" : "payments settle"} everything, the fewest possible.`
            : undefined
        }>
          <SettlementList />
        </Card>

        <Card title="Per person" hint="Paid is what they put in. Share is what they actually used.">
          <div className="overflow-x-auto">
            <table className="money w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="pb-2 font-medium">Person</th>
                  <th className="pb-2 text-right font-medium">Paid</th>
                  <th className="pb-2 text-right font-medium">Share</th>
                  <th className="pb-2 text-right font-medium">Net</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {t.balances.map((b) => {
                  const m = t.memberById.get(b.memberId);
                  return (
                    <tr key={b.memberId}>
                      <td className="py-2">
                        <span className="flex items-center gap-2">
                          <MemberAvatar member={m} size="xs" />
                          <span className="max-w-24 truncate font-medium sm:max-w-none">{m?.display_name}</span>
                        </span>
                      </td>
                      <td className="py-2 text-right">{compact(b.paid)}</td>
                      <td className="py-2 text-right">{compact(b.consumed)}</td>
                      <td
                        className={cn(
                          "py-2 text-right font-semibold",
                          b.net > 0 ? "text-success" : b.net < 0 ? "text-destructive" : "text-muted-foreground",
                        )}
                      >
                        {b.net > 0 ? "+" : b.net < 0 ? "−" : ""}
                        {compact(Math.abs(b.net))}
                      </td>
                    </tr>
                  );
                })}
                <tr className="font-semibold">
                  <td className="py-2">Total</td>
                  <td className="py-2 text-right">{compact(total)}</td>
                  <td className="py-2 text-right">{compact(total)}</td>
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
        </Card>

        <Card title="By category">
          <div className="flex flex-col items-center gap-4 sm:flex-row">
            <div className="h-48 w-48 shrink-0" role="img" aria-label="Category breakdown donut chart">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={cats} dataKey="amount" nameKey="category" innerRadius={52} outerRadius={84} paddingAngle={2} strokeWidth={0}>
                    {cats.map((x) => (
                      <Cell key={x.category} fill={CATEGORY_COLOR[x.category]} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(v, name) => [money(Number(v)), CATEGORY_LABEL[name as keyof typeof CATEGORY_LABEL] ?? String(name)]}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <ul className="flex w-full flex-col gap-1.5 text-sm">
              {cats
                .slice()
                .sort((a, b) => b.amount - a.amount)
                .map((x) => (
                  <li key={x.category} className="flex items-center gap-2">
                    <span className="size-3 shrink-0 rounded-sm" style={{ background: CATEGORY_COLOR[x.category] }} />
                    <span className="flex-1">{CATEGORY_LABEL[x.category]}</span>
                    <span className="money text-xs text-muted-foreground">{Math.round((x.amount * 100) / total)}%</span>
                    <span className="money w-24 text-right font-medium">{money(x.amount)}</span>
                  </li>
                ))}
            </ul>
          </div>
        </Card>

        <Card title="Day by day" hint="Fixed costs count on the day they're dated.">
          <div className="h-56" role="img" aria-label="Spending per day, stacked by category">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dayData} margin={{ top: 4, right: 4, left: -8, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="name" tickLine={false} axisLine={false} fontSize={12} stroke="var(--muted-foreground)" />
                <YAxis tickLine={false} axisLine={false} fontSize={11} stroke="var(--muted-foreground)" tickFormatter={fromMajor} width={64} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  cursor={{ fill: "var(--muted)" }}
                  labelFormatter={(_, p) => (p?.[0]?.payload as { label?: string } | undefined)?.label ?? ""}
                  formatter={(v, name) => [fromMajor(Number(v)), CATEGORY_LABEL[name as keyof typeof CATEGORY_LABEL] ?? String(name)]}
                />
                {EXPENSE_CATS.map((k) => (
                  <Bar key={k} dataKey={k} stackId="a" fill={CATEGORY_COLOR[k]} maxBarSize={44} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card title="Paid vs actual share" hint="Who fronted the money compared with what they used.">
          <div style={{ height: Math.max(160, personData.length * 56) }} role="img" aria-label="Paid versus own share per person">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={personData} layout="vertical" margin={{ top: 0, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid horizontal={false} stroke="var(--border)" />
                <XAxis type="number" tickLine={false} axisLine={false} fontSize={11} stroke="var(--muted-foreground)" tickFormatter={fromMajor} />
                <YAxis type="category" dataKey="name" tickLine={false} axisLine={false} fontSize={12} stroke="var(--muted-foreground)" width={72} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--muted)" }} formatter={(v) => fromMajor(Number(v))} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Paid" fill="var(--chart-1)" radius={[0, 4, 4, 0]} maxBarSize={16} />
                <Bar dataKey="Own share" fill="var(--chart-2)" radius={[0, 4, 4, 0]} maxBarSize={16} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        {stops.length > 0 && (
          <Card title="Spend by stop" hint="Each expense is tagged with where the group was that day.">
            <ul className="flex flex-col gap-2.5">
              {stops.map((s) => (
                <li key={s.stopId ?? "none"}>
                  <div className="mb-1 flex justify-between text-sm">
                    <span className="font-medium">{s.name}</span>
                    <span className="money">{money(s.amount)}</span>
                  </div>
                  <div className="h-2.5 rounded-full bg-muted">
                    <div
                      className={cn("h-full rounded-full", s.stopId ? "bg-brand" : "bg-muted-foreground/50")}
                      style={{ width: `${(s.amount / maxStop) * 100}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        )}

        {budgets.size > 0 && (
          <Card title="Budget vs actual" hint={`Budget of ${money(t.trip.budget_per_person_minor ?? 0)} per person for the full trip.`}>
            <div className="flex flex-col gap-4">
              {t.members.map((m) => {
                const s = budgets.get(m.id);
                return s ? <BudgetBar key={m.id} member={m} status={s} compact /> : null;
              })}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}

function Card({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border bg-card p-4 shadow-sm">
      <h3 className="font-heading font-semibold">{title}</h3>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}
