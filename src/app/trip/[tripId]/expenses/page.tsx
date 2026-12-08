"use client";

import { useEffect, useMemo, useState } from "react";
import { Pencil, Pin, ReceiptText, Search, ShieldCheck, X } from "lucide-react";
import {
  AppSheet,
  CategoryBadge,
  Chip,
  EmptyState,
  MemberAvatar,
  NativeSelect,
  TextInput,
} from "@/components/common";
import { Button } from "@/components/ui/button";
import { useTrip } from "@/components/trip/TripProvider";
import { useExpenseSheet } from "@/components/expenses/ExpenseSheetHost";
import { formatMoney } from "@/lib/currency";
import { CATEGORY_LABEL, shortDate, weekdayDate } from "@/lib/format";
import { dayNumber } from "@/lib/trip/dates";
import { EXPENSE_CATS, type Expense, type ExpenseCat, type ExpenseShare } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function ExpensesPage() {
  const t = useTrip();
  const { openNew, openEdit } = useExpenseSheet();
  const [cat, setCat] = useState<ExpenseCat | null>(null);
  const [person, setPerson] = useState("");
  const [stop, setStop] = useState("");
  const [query, setQuery] = useState("");
  const [detail, setDetail] = useState<string | null>(null);

  useEffect(() => {
    const s = new URLSearchParams(window.location.search).get("stop");
    if (s) setStop(s);
  }, []);

  const sharesByExpense = useMemo(() => {
    const map = new Map<string, ExpenseShare[]>();
    for (const s of t.shares) {
      const list = map.get(s.expense_id);
      if (list) list.push(s);
      else map.set(s.expense_id, [s]);
    }
    return map;
  }, [t.shares]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return t.expenses.filter((e) => {
      if (cat && e.category !== cat) return false;
      if (stop && (stop === "none" ? e.stop_id !== null : e.stop_id !== stop)) return false;
      if (q && !e.title.toLowerCase().includes(q)) return false;
      if (person) {
        const involved =
          e.paid_by === person || (sharesByExpense.get(e.id) ?? []).some((s) => s.member_id === person);
        if (!involved) return false;
      }
      return true;
    });
  }, [t.expenses, cat, stop, query, person, sharesByExpense]);

  const fixed = filtered.filter((e) => e.is_fixed_cost);
  const regular = filtered.filter((e) => !e.is_fixed_cost);
  const days = useMemo(() => {
    const map = new Map<string, Expense[]>();
    for (const e of regular) {
      const list = map.get(e.expense_date);
      if (list) list.push(e);
      else map.set(e.expense_date, [e]);
    }
    return [...map.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
  }, [regular]);

  const filtering = Boolean(cat || person || stop || query.trim());
  const total = filtered.reduce((s, e) => s + e.amount_minor, 0);
  const detailExpense = detail ? (t.expenses.find((e) => e.id === detail) ?? null) : null;

  function row(e: Expense) {
    const shares = sharesByExpense.get(e.id) ?? [];
    const mine = shares.find((s) => s.member_id === t.me!.id)?.share_minor ?? 0;
    const payer = t.memberById.get(e.paid_by);
    const iPaid = e.paid_by === t.me!.id;
    const lent = iPaid ? e.amount_minor - mine : 0;
    const override = shares.some((s) => s.is_override);
    return (
      <li key={e.id}>
        <button
          className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition-colors hover:bg-muted"
          onClick={() => setDetail(e.id)}
        >
          <CategoryBadge cat={e.category} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span className="truncate font-medium">{e.title}</span>
              {override && (
                <ShieldCheck className="size-3.5 shrink-0 text-primary" aria-label="Someone was included by the admin" />
              )}
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              {iPaid ? "You" : (payer?.display_name ?? "Someone")} paid · split {shares.length}{" "}
              {shares.length === 1 ? "way" : "ways"}
              {e.is_fixed_cost ? ` · ${shortDate(e.expense_date)}` : ""}
            </span>
          </span>
          <span className="shrink-0 text-right">
            <span className="money block font-semibold">{formatMoney(e.amount_minor, t.currency)}</span>
            <span
              className={cn(
                "money block text-xs",
                iPaid && lent > 0 ? "text-success" : !iPaid && mine > 0 ? "text-destructive" : "text-muted-foreground",
              )}
            >
              {iPaid && lent > 0
                ? `you lent ${formatMoney(lent, t.currency)}`
                : !iPaid && mine > 0
                  ? `you owe ${formatMoney(mine, t.currency)}`
                  : iPaid
                    ? "paid for yourself"
                    : "not involved"}
            </span>
          </span>
        </button>
      </li>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <TextInput
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search expenses"
            aria-label="Search expenses"
            className="h-10 pl-9 text-sm"
          />
        </div>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          <Chip selected={cat === null} onClick={() => setCat(null)}>
            All
          </Chip>
          {EXPENSE_CATS.map((c) => (
            <Chip key={c} selected={cat === c} onClick={() => setCat(cat === c ? null : c)} className="shrink-0">
              {CATEGORY_LABEL[c]}
            </Chip>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <NativeSelect value={person} onChange={(e) => setPerson(e.target.value)} aria-label="Filter by person" className="h-10 text-sm">
            <option value="">Everyone</option>
            {t.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.display_name}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect value={stop} onChange={(e) => setStop(e.target.value)} aria-label="Filter by stop" className="h-10 text-sm">
            <option value="">All stops</option>
            {t.stops.map((s) => (
              <option key={s.id} value={s.id}>
                Spent in {s.name}
              </option>
            ))}
            <option value="none">Not tied to a stop</option>
          </NativeSelect>
        </div>
        {filtering && (
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">
              {filtered.length} {filtered.length === 1 ? "expense" : "expenses"} ·{" "}
              <span className="money font-medium text-foreground">{formatMoney(total, t.currency)}</span>
            </span>
            <button
              className="inline-flex items-center gap-1 font-medium text-primary"
              onClick={() => {
                setCat(null);
                setPerson("");
                setStop("");
                setQuery("");
              }}
            >
              <X className="size-3.5" /> Clear filters
            </button>
          </div>
        )}
      </div>

      {t.expenses.length === 0 ? (
        <EmptyState
          icon={ReceiptText}
          title="No expenses yet"
          body="Add the first one. It takes an amount, a title and one tap."
          action={
            t.canWrite ? (
              <Button className="h-11 px-4" onClick={() => openNew()}>
                Add the first expense
              </Button>
            ) : undefined
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState icon={Search} title="Nothing matches" body="Try a different filter or clear them." />
      ) : (
        <>
          {fixed.length > 0 && (
            <section className="rounded-2xl border bg-card p-2 shadow-sm">
              <h2 className="flex items-center gap-1.5 px-2 pt-1 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                <Pin className="size-3.5" /> Fixed costs
              </h2>
              <ul>{fixed.map(row)}</ul>
            </section>
          )}
          {days.map(([date, list]) => (
            <section key={date} className="rounded-2xl border bg-card p-2 shadow-sm">
              <h2 className="flex items-center justify-between px-2 pt-1 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                <span>
                  Day {dayNumber(t.trip.start_date, date)} · {weekdayDate(date)}
                </span>
                <span className="money">{formatMoney(list.reduce((s, e) => s + e.amount_minor, 0), t.currency)}</span>
              </h2>
              <ul>{list.map(row)}</ul>
            </section>
          ))}
        </>
      )}

      <AppSheet
        open={Boolean(detailExpense)}
        onOpenChange={(o) => !o && setDetail(null)}
        title={detailExpense?.title ?? "Expense"}
        footer={
          detailExpense &&
          t.canWrite &&
          (t.isAdmin || detailExpense.created_by === t.me!.id || detailExpense.paid_by === t.me!.id) ? (
            <Button
              className="h-11 flex-1"
              onClick={() => {
                const e = detailExpense;
                setDetail(null);
                openEdit(e);
              }}
            >
              <Pencil /> Edit expense
            </Button>
          ) : undefined
        }
      >
        {detailExpense && (
          <ExpenseDetail expense={detailExpense} shares={sharesByExpense.get(detailExpense.id) ?? []} />
        )}
      </AppSheet>
    </div>
  );
}

function ExpenseDetail({ expense, shares }: { expense: Expense; shares: ExpenseShare[] }) {
  const t = useTrip();
  const payer = t.memberById.get(expense.paid_by);
  const stop = t.stops.find((s) => s.id === expense.stop_id);
  const sorted = [...shares].sort(
    (a, b) => (t.memberById.get(a.member_id)?.seq ?? 0) - (t.memberById.get(b.member_id)?.seq ?? 0),
  );
  const sum = shares.reduce((s, x) => s + x.share_minor, 0);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <CategoryBadge cat={expense.category} className="size-12" />
        <div>
          <p className="money font-heading text-2xl font-bold">{formatMoney(expense.amount_minor, t.currency)}</p>
          <p className="text-sm text-muted-foreground">
            {CATEGORY_LABEL[expense.category]} · Day {dayNumber(t.trip.start_date, expense.expense_date)} ·{" "}
            {weekdayDate(expense.expense_date)}
            {stop ? ` · ${stop.name}` : ""}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 rounded-xl bg-muted/60 p-3 text-sm">
        <MemberAvatar member={payer} size="sm" />
        <span>
          <span className="font-medium">{payer?.display_name ?? "Someone"}</span> paid the full amount
          {expense.is_fixed_cost ? " (fixed cost)" : ""}
        </span>
      </div>
      <div>
        <p className="mb-1.5 text-sm font-medium">
          {expense.split === "equal" ? "Split equally between" : "Split by exact amounts"}
        </p>
        <ul className="divide-y rounded-xl border">
          {sorted.map((s) => {
            const m = t.memberById.get(s.member_id);
            return (
              <li key={s.member_id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <MemberAvatar member={m} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{m?.display_name ?? "Someone"}</span>
                  {s.is_override && (
                    <span className="flex items-center gap-1 text-xs text-primary">
                      <ShieldCheck className="size-3" /> Included by admin (wasn&apos;t on the trip that day)
                    </span>
                  )}
                  {s.member_id === expense.paid_by && (
                    <span className="text-xs text-muted-foreground">Own share, not a debt</span>
                  )}
                </span>
                <span className="money font-medium">{formatMoney(s.share_minor, t.currency)}</span>
              </li>
            );
          })}
          <li className="flex items-center justify-between bg-muted/40 px-3 py-2 text-sm font-semibold">
            <span>Total of shares</span>
            <span className="money">{formatMoney(sum, t.currency)}</span>
          </li>
        </ul>
      </div>
      <p className="text-xs text-muted-foreground">
        Added by {t.memberById.get(expense.created_by)?.display_name ?? "someone"}.
      </p>
    </div>
  );
}
