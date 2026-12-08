"use client";

import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronDown, Mic, MicOff, ShieldCheck, Sparkles, Trash2 } from "lucide-react";
import {
  AppSheet,
  BusyButton,
  CATEGORY_ICON,
  Chip,
  Field,
  MemberAvatar,
  NativeSelect,
  TextInput,
  inputClass,
} from "@/components/common";
import { Button } from "@/components/ui/button";
import { useTrip } from "@/components/trip/TripProvider";
import { ConflictDialog } from "@/components/trip/ConflictDialog";
import { deleteExpense, saveExpense, type TripBundle } from "@/lib/api";
import { aiPost } from "@/lib/aiClient";
import { currencyInfo, formatMoney, fromMinor, toMinor } from "@/lib/currency";
import { toAppError } from "@/lib/errors";
import { CATEGORY_LABEL, shortDate } from "@/lib/format";
import { defaultParticipants, isEligible, splitEqual, validateExact } from "@/lib/money";
import { addDays, todayInTz } from "@/lib/trip/dates";
import { matchMember } from "@/lib/trip/matchMember";
import { parseExpenseLocal } from "@/lib/trip/parseExpenseLocal";
import { parsedExpenseSchema, type ParsedExpense } from "@/lib/trip/parsedExpense";
import { stopForDate } from "@/lib/trip/stopForDate";
import { EXPENSE_CATS, type Expense, type ExpenseCat, type Member, type SplitType } from "@/lib/types";
import { useAiEnabled } from "@/hooks/useAiEnabled";
import { useSpeech } from "@/hooks/useSpeech";
import { cn } from "@/lib/utils";

const QUICK_TITLES: Record<ExpenseCat, string[]> = {
  food: ["Breakfast", "Lunch", "Dinner", "Snacks", "Chai"],
  transport: ["Cab", "Fuel", "Auto", "Tickets", "Parking"],
  stay: ["Hotel", "Hostel", "Homestay"],
  activities: ["Entry tickets", "Guide", "Boat ride"],
  shopping: ["Souvenirs", "Groceries"],
  other: ["Tips", "Medicines"],
};

type MagicField = "amount" | "title" | "category" | "date" | "paid_by" | "split";

export function ExpenseSheet({
  open,
  onOpenChange,
  expense,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  expense: Expense | null;
}) {
  const t = useTrip();
  const qc = useQueryClient();
  const ai = useAiEnabled();
  const editing = Boolean(expense);
  const currency = t.currency;
  const symbol = currencyInfo(currency)?.symbol ?? currency;
  const tz = t.trip.timezone;
  const today = todayInTz(tz);
  const clampedToday =
    today < t.trip.start_date ? t.trip.start_date : today > t.trip.end_date ? t.trip.end_date : today;

  const existingShares = useMemo(
    () => (expense ? t.shares.filter((s) => s.expense_id === expense.id) : []),
    // Snapshot once when the sheet opens; later realtime changes surface as a conflict on save.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [expense?.id],
  );

  const [amount, setAmount] = useState(expense ? fromMinor(expense.amount_minor, currency) : "");
  const [title, setTitle] = useState(expense?.title ?? "");
  const [category, setCategory] = useState<ExpenseCat>(expense?.category ?? "food");
  const [date, setDate] = useState(expense?.expense_date ?? clampedToday);
  const [paidBy, setPaidBy] = useState(expense?.paid_by ?? t.me!.id);
  const [split, setSplit] = useState<SplitType>(expense?.split ?? "equal");
  const [fixed, setFixed] = useState(expense?.is_fixed_cost ?? false);
  const [selected, setSelected] = useState<Set<string>>(() =>
    expense
      ? new Set(existingShares.map((s) => s.member_id))
      : new Set(defaultParticipants(t.members, clampedToday).map((m) => m.id)),
  );
  const [exact, setExact] = useState<Record<string, string>>(() =>
    expense?.split === "exact"
      ? Object.fromEntries(existingShares.map((s) => [s.member_id, fromMinor(s.share_minor, currency)]))
      : {},
  );
  const [participantsTouched, setParticipantsTouched] = useState(editing);
  const [stopId, setStopId] = useState<string | null>(
    expense ? expense.stop_id : stopForDate(t.stops, clampedToday, tz),
  );
  const [stopTouched, setStopTouched] = useState(editing);
  const [version, setVersion] = useState<number | null>(expense?.version ?? null);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [conflict, setConflict] = useState<Expense | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Magic add
  const [magicText, setMagicText] = useState("");
  const [magicBusy, setMagicBusy] = useState(false);
  const [magicFields, setMagicFields] = useState<Set<MagicField>>(new Set());
  const [magicNotes, setMagicNotes] = useState<string[]>([]);
  const speech = useSpeech((text, final) => {
    setMagicText(text);
    if (final && text) runMagic(text);
  });

  const amountMinor = toMinor(amount, currency);
  const eligible = useMemo(() => t.members.filter((m) => isEligible(m, date)), [t.members, date]);
  const ineligible = useMemo(() => t.members.filter((m) => !isEligible(m, date)), [t.members, date]);

  function changeDate(next: string) {
    setDate(next);
    if (!participantsTouched) {
      setSelected(new Set(defaultParticipants(t.members, next).map((m) => m.id)));
    } else if (!t.isAdmin) {
      // A member can't keep people who weren't on the trip that day.
      setSelected((prev) => {
        const keep = new Set<string>();
        for (const m of t.members) if (prev.has(m.id) && isEligible(m, next)) keep.add(m.id);
        return keep;
      });
    }
    if (!stopTouched) setStopId(stopForDate(t.stops, next, tz));
  }

  function toggle(member: Member) {
    setParticipantsTouched(true);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(member.id)) next.delete(member.id);
      else next.add(member.id);
      return next;
    });
  }

  function toggleFixed(on: boolean) {
    setFixed(on);
    if (on && !editing && date === clampedToday) changeDate(t.trip.start_date);
    if (on && category === "food") setCategory("stay");
  }

  const selectedMembers = t.members.filter((m) => selected.has(m.id));

  // ---- shares (always computed by the deterministic money core) -------------
  const computed = useMemo(() => {
    if (amountMinor == null || amountMinor <= 0) return { shares: null, error: "Enter an amount" };
    if (selectedMembers.length === 0) return { shares: null, error: "Pick at least one person" };
    if (split === "equal") {
      if (amountMinor < selectedMembers.length) {
        return { shares: null, error: "The amount is too small to split between this many people" };
      }
      return { shares: splitEqual(amountMinor, selectedMembers), error: null };
    }
    const rows = [];
    for (const m of selectedMembers) {
      const raw = (exact[m.id] ?? "").trim();
      const v = raw === "" ? 0 : toMinor(raw, currency);
      if (v == null || v < 0) return { shares: null, error: `Check the amount for ${m.display_name}` };
      rows.push({ member_id: m.id, share_minor: v });
    }
    const res = validateExact(amountMinor, rows);
    if (!res.ok) {
      return {
        shares: null,
        diff: res.diff,
        error:
          res.diff > 0
            ? `${formatMoney(res.diff, currency)} left to assign`
            : res.diff < 0
              ? `${formatMoney(-res.diff, currency)} over the total`
              : "Assign an amount to at least one person",
      };
    }
    return { shares: res.shares, error: null };
  }, [amountMinor, selectedMembers, split, exact, currency]);

  const shareOf = (id: string) => computed.shares?.find((s) => s.member_id === id)?.share_minor;

  const titleError = title.trim() ? null : "What was it for?";
  const outsideTrip = date < t.trip.start_date || date > t.trip.end_date;

  function splitRestEqually() {
    if (amountMinor == null) return;
    let assigned = 0;
    const blank: Member[] = [];
    for (const m of selectedMembers) {
      const raw = (exact[m.id] ?? "").trim();
      const v = raw === "" ? null : toMinor(raw, currency);
      if (v == null || v === 0) blank.push(m);
      else assigned += v;
    }
    const rest = amountMinor - assigned;
    if (blank.length === 0 || rest < blank.length) return;
    const parts = splitEqual(rest, blank);
    setExact((prev) => {
      const next = { ...prev };
      for (const p of parts) next[p.member_id] = fromMinor(p.share_minor, currency);
      return next;
    });
  }

  // ---- magic add ------------------------------------------------------------
  function applyParsed(p: ParsedExpense) {
    const filled = new Set<MagicField>();
    const notes: string[] = [];
    let nextDate = date;

    if (p.amount && toMinor(p.amount, currency) != null) {
      setAmount(p.amount.replace(/,/g, ""));
      filled.add("amount");
    } else notes.push("the amount");

    if (p.title) {
      setTitle(p.title.charAt(0).toUpperCase() + p.title.slice(1, 80));
      filled.add("title");
    }
    if (p.category) {
      setCategory(p.category);
      filled.add("category");
    }
    if (p.date && /^\d{4}-\d{2}-\d{2}$/.test(p.date)) {
      nextDate = p.date;
      setDate(p.date);
      if (!stopTouched) setStopId(stopForDate(t.stops, p.date, tz));
      filled.add("date");
    }
    if (p.paid_by) {
      const m = matchMember(p.paid_by, t.members, t.me!.id);
      if (m) {
        setPaidBy(m.id);
        filled.add("paid_by");
      } else notes.push(`who “${p.paid_by}” is`);
    }

    // People: eligibility on that date always applies; the model can't override it.
    const onTrip = defaultParticipants(t.members, nextDate);
    const onTripIds = new Set(onTrip.map((m) => m.id));
    if (p.split === "exact" && p.exact && p.exact.length > 0) {
      const amounts: Record<string, string> = {};
      const ids = new Set<string>();
      for (const row of p.exact) {
        const m = matchMember(row.name, t.members, t.me!.id);
        if (m && onTripIds.has(m.id) && toMinor(row.amount, currency) != null) {
          ids.add(m.id);
          amounts[m.id] = row.amount.replace(/,/g, "");
        } else notes.push(`the share for “${row.name}”`);
      }
      if (ids.size > 0) {
        setSplit("exact");
        setExact(amounts);
        setSelected(ids);
        setParticipantsTouched(true);
        filled.add("split");
      }
    } else if (Array.isArray(p.participants) && p.participants.length > 0) {
      const ids = new Set<string>();
      for (const name of p.participants) {
        const m = matchMember(name, t.members, t.me!.id);
        if (!m) notes.push(`who “${name}” is`);
        else if (!onTripIds.has(m.id)) notes.push(`${m.display_name} wasn't on the trip that day`);
        else ids.add(m.id);
      }
      if (ids.size > 0) {
        setSplit("equal");
        setSelected(ids);
        setParticipantsTouched(true);
        filled.add("split");
      }
    } else {
      setSelected(onTripIds);
      setParticipantsTouched(false);
      if (p.participants === "all") filled.add("split");
    }

    setMagicFields(filled);
    setMagicNotes(notes);
    if (filled.size === 0) toast.info("Couldn't pick anything out of that. Try “Riya paid 2400 for dinner”.");
  }

  async function runMagic(text: string) {
    const input = text.trim();
    if (!input || magicBusy) return;
    setMagicBusy(true);
    let parsed: ParsedExpense | null = null;
    if (ai) {
      try {
        const res = await aiPost<{ parsed: unknown }>("/api/parse-expense", {
          text: input,
          today,
          tripStart: t.trip.start_date,
          tripEnd: t.trip.end_date,
          currency,
          members: t.members.map((m) => m.display_name),
          me: t.me!.display_name,
        });
        const check = parsedExpenseSchema.safeParse(res.parsed);
        if (check.success) parsed = check.data;
      } catch {
        parsed = null; // fall through to the local parser
      }
    }
    if (!parsed) parsed = parseExpenseLocal(input, { today, tripStart: t.trip.start_date });
    applyParsed(parsed);
    setMagicBusy(false);
  }

  // ---- save / delete ----------------------------------------------------------
  async function submit(overrideVersion?: number) {
    setTried(true);
    if (titleError || !computed.shares || amountMinor == null) return;
    setBusy(true);
    try {
      await saveExpense(
        t.tripId,
        {
          ...(expense ? { id: expense.id } : {}),
          title: title.trim(),
          amount_minor: amountMinor,
          category,
          expense_date: date,
          paid_by: paidBy,
          split,
          is_fixed_cost: fixed,
          stop_id: stopId,
          notes: expense?.notes ?? null,
        },
        computed.shares,
        editing ? (overrideVersion ?? version) : null,
      );
      await t.refresh();
      toast.success(editing ? "Expense updated" : "Expense added");
      onOpenChange(false);
    } catch (e) {
      const err = toAppError(e);
      if (err.code === "TS409" && expense) {
        await t.refresh();
        const fresh = qc
          .getQueryData<TripBundle>(["trip", t.tripId])
          ?.expenses.find((x) => x.id === expense.id);
        if (fresh) setConflict(fresh);
        else {
          toast.error("This expense was deleted by someone else.");
          onOpenChange(false);
        }
      } else if (err.code === "TS404" && expense) {
        toast.error("This expense was deleted by someone else.");
        await t.refresh();
        onOpenChange(false);
      } else {
        toast.error(err.message);
      }
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!expense) return;
    setBusy(true);
    const ok = await t.act(() => deleteExpense(expense.id, null), "Expense deleted");
    setBusy(false);
    if (ok) onOpenChange(false);
  }

  const tag = (f: MagicField) =>
    magicFields.has(f) ? (
      <span className="ml-1.5 inline-flex items-center gap-0.5 rounded-full bg-brand/20 px-1.5 text-[10px] font-medium">
        <Sparkles className="size-2.5" /> from your sentence
      </span>
    ) : null;

  const perHead =
    split === "equal" && computed.shares && computed.shares.length > 0
      ? formatMoney(Math.min(...computed.shares.map((s) => s.share_minor)), currency)
      : null;

  return (
    <>
      <AppSheet
        open={open}
        onOpenChange={onOpenChange}
        title={editing ? "Edit expense" : "Add expense"}
        footer={
          <>
            {editing &&
              (confirmDelete ? (
                <Button variant="destructive" className="h-11" disabled={busy} onClick={remove}>
                  Confirm delete
                </Button>
              ) : (
                <Button
                  variant="outline"
                  size="icon-lg"
                  className="size-11"
                  aria-label="Delete expense"
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 />
                </Button>
              ))}
            <BusyButton busy={busy} className="flex-1" onClick={() => submit()}>
              {editing ? "Save changes" : "Save expense"}
            </BusyButton>
          </>
        }
      >
        <div className="flex flex-col gap-5">
          {!editing && (
            <div className="rounded-xl border border-brand/40 bg-brand/10 p-3" data-tour="magic-add">
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  runMagic(magicText);
                }}
              >
                <input
                  className={cn(inputClass, "h-10 text-sm")}
                  value={magicText}
                  onChange={(e) => setMagicText(e.target.value)}
                  placeholder="Riya paid 2400 for dinner, split with everyone"
                  aria-label="Describe the expense in a sentence"
                />
                {speech.supported && (
                  <Button
                    type="button"
                    variant={speech.listening ? "default" : "outline"}
                    size="icon-lg"
                    className="size-10 shrink-0"
                    aria-label={speech.listening ? "Stop listening" : "Speak the expense"}
                    onClick={() => (speech.listening ? speech.stop() : speech.start())}
                  >
                    {speech.listening ? <MicOff /> : <Mic />}
                  </Button>
                )}
                <BusyButton
                  type="submit"
                  busy={magicBusy}
                  disabled={!magicText.trim()}
                  className="h-10 shrink-0 bg-brand text-brand-foreground hover:bg-brand/90"
                >
                  <Sparkles className="size-4" /> Fill
                </BusyButton>
              </form>
              <p className="mt-1.5 text-xs text-muted-foreground">
                {speech.listening
                  ? "Listening…"
                  : magicNotes.length > 0
                    ? `Couldn't tell ${magicNotes.join(", ")}. Check the fields below.`
                    : "Magic add fills the form for you. You review it, and the app does the maths."}
              </p>
            </div>
          )}

          <div>
            <label className="text-sm font-medium" htmlFor="exp-amount">
              Amount {tag("amount")}
            </label>
            <div className="mt-1.5 flex items-center gap-2 rounded-xl border border-input bg-background px-3 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/40 dark:bg-input/30">
              <span className="text-2xl font-semibold text-muted-foreground">{symbol}</span>
              <input
                id="exp-amount"
                inputMode="decimal"
                autoFocus={!editing}
                className="money h-14 w-full bg-transparent text-3xl font-bold outline-none placeholder:text-muted-foreground/50"
                placeholder="0"
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, ""))}
              />
            </div>
            {tried && (amountMinor == null || amountMinor <= 0) && (
              <p className="mt-1 text-xs text-destructive" role="alert">
                Enter a valid amount
              </p>
            )}
          </div>

          <div>
            <Field label="What was it for?" error={tried ? titleError : null}>
              <TextInput
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Dinner in Jaipur"
                maxLength={80}
              />
            </Field>
            {tag("title")}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {QUICK_TITLES[category].map((q) => (
                <button
                  key={q}
                  type="button"
                  className="rounded-full bg-muted px-2.5 py-1 text-xs hover:bg-secondary"
                  onClick={() => setTitle(q)}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-sm font-medium">Category {tag("category")}</p>
            <div className="flex flex-wrap gap-2">
              {EXPENSE_CATS.map((c) => {
                const Icon = CATEGORY_ICON[c];
                return (
                  <Chip key={c} selected={category === c} onClick={() => setCategory(c)}>
                    <Icon className="size-4" /> {CATEGORY_LABEL[c]}
                  </Chip>
                );
              })}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Field
                label="Date"
                hint={outsideTrip ? "Heads up: this is outside the trip dates." : undefined}
              >
                <TextInput type="date" value={date} onChange={(e) => e.target.value && changeDate(e.target.value)} />
              </Field>
              {tag("date")}
              <div className="mt-2 flex gap-1.5">
                <button type="button" className="rounded-full bg-muted px-2.5 py-1 text-xs hover:bg-secondary" onClick={() => changeDate(today)}>
                  Today
                </button>
                <button type="button" className="rounded-full bg-muted px-2.5 py-1 text-xs hover:bg-secondary" onClick={() => changeDate(addDays(today, -1))}>
                  Yesterday
                </button>
              </div>
            </div>
            <Field label="Where" hint={stopTouched ? undefined : "Picked from the route for that date"}>
              <NativeSelect
                value={stopId ?? ""}
                onChange={(e) => {
                  setStopTouched(true);
                  setStopId(e.target.value || null);
                }}
              >
                <option value="">Not tied to a stop</option>
                {t.stops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>

          <div>
            <p className="mb-1.5 text-sm font-medium">Paid by {tag("paid_by")}</p>
            <div className="flex flex-wrap gap-2">
              {t.members.map((m) => (
                <Chip key={m.id} selected={paidBy === m.id} onClick={() => setPaidBy(m.id)} className="pl-1">
                  <MemberAvatar member={m} size="sm" />
                  {m.id === t.me!.id ? "You" : m.display_name}
                </Chip>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-sm font-medium">Split {tag("split")}</p>
              <div className="inline-flex rounded-lg bg-muted p-0.5" role="group" aria-label="Split type">
                {(["equal", "exact"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={split === s}
                    onClick={() => setSplit(s)}
                    className={cn(
                      "rounded-md px-3 py-1.5 text-sm font-medium",
                      split === s ? "bg-card shadow-sm" : "text-muted-foreground",
                    )}
                  >
                    {s === "equal" ? "Equally" : "Exact amounts"}
                  </button>
                ))}
              </div>
            </div>

            <ul className="divide-y rounded-xl border">
              {eligible.map((m) => (
                <ParticipantRow
                  key={m.id}
                  member={m}
                  you={m.id === t.me!.id}
                  checked={selected.has(m.id)}
                  onToggle={() => toggle(m)}
                  split={split}
                  share={shareOf(m.id)}
                  currency={currency}
                  symbol={symbol}
                  exactValue={exact[m.id] ?? ""}
                  onExact={(v) => setExact((p) => ({ ...p, [m.id]: v }))}
                />
              ))}
            </ul>

            {ineligible.length > 0 && (
              <details className="group mt-2 rounded-xl border bg-muted/40" open={ineligible.some((m) => selected.has(m.id))}>
                <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-sm text-muted-foreground">
                  Not on the trip that day ({ineligible.length})
                  <ChevronDown className="size-4 transition-transform group-open:rotate-180" />
                </summary>
                <ul className="divide-y border-t">
                  {ineligible.map((m) => (
                    <ParticipantRow
                      key={m.id}
                      member={m}
                      you={m.id === t.me!.id}
                      checked={selected.has(m.id)}
                      disabled={!t.isAdmin}
                      onToggle={() => toggle(m)}
                      split={split}
                      share={shareOf(m.id)}
                      currency={currency}
                      symbol={symbol}
                      exactValue={exact[m.id] ?? ""}
                      onExact={(v) => setExact((p) => ({ ...p, [m.id]: v }))}
                      reason={
                        m.active_from > date
                          ? `Joined ${shortDate(m.active_from)}`
                          : `Left ${shortDate(m.active_until ?? date)}`
                      }
                      override={selected.has(m.id)}
                    />
                  ))}
                </ul>
                <p className="px-3 py-2 text-xs text-muted-foreground">
                  {t.isAdmin
                    ? "As admin you can include them anyway. The expense will be marked “Included by admin”."
                    : "Only the trip admin can include someone for a day they weren't on the trip."}
                </p>
              </details>
            )}

            <div className="mt-2 flex min-h-5 flex-wrap items-center justify-between gap-2 text-xs">
              {computed.error && (tried || split === "exact") && amount !== "" ? (
                <span className="font-medium text-destructive" role="alert">
                  {computed.error}
                </span>
              ) : perHead ? (
                <span className="text-muted-foreground">
                  {selectedMembers.length} {selectedMembers.length === 1 ? "person" : "people"} · {perHead} each
                  {computed.shares && new Set(computed.shares.map((s) => s.share_minor)).size > 1
                    ? " (rounding spread so it adds up exactly)"
                    : ""}
                </span>
              ) : (
                <span />
              )}
              {split === "exact" && (computed.diff ?? 0) > 0 && (
                <button type="button" className="font-medium text-primary underline-offset-2 hover:underline" onClick={splitRestEqually}>
                  Split the rest equally
                </button>
              )}
            </div>
          </div>

          <label className="flex items-start gap-3 rounded-xl border p-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-[var(--primary)]"
              checked={fixed}
              onChange={(e) => toggleFixed(e.target.checked)}
            />
            <span>
              <span className="font-medium">Fixed or pre-booked cost</span>
              <span className="block text-muted-foreground">
                Hotel bookings, rentals or tickets known in advance. Choose exactly who shares it.
              </span>
            </span>
          </label>
        </div>
      </AppSheet>

      <ConflictDialog
        open={Boolean(conflict)}
        who="Someone"
        what="this expense"
        theirs={
          conflict
            ? [
                ["Title", conflict.title],
                ["Amount", formatMoney(conflict.amount_minor, currency)],
                ["Date", shortDate(conflict.expense_date)],
                ["Paid by", t.memberById.get(conflict.paid_by)?.display_name ?? "?"],
              ]
            : []
        }
        mine={[
          ["Title", title],
          ["Amount", amountMinor != null ? formatMoney(amountMinor, currency) : amount],
          ["Date", shortDate(date)],
          ["Paid by", t.memberById.get(paidBy)?.display_name ?? "?"],
        ]}
        onKeepMine={() => {
          const v = conflict!.version;
          setVersion(v);
          setConflict(null);
          submit(v);
        }}
        onUseTheirs={() => {
          setConflict(null);
          onOpenChange(false);
        }}
      />
    </>
  );
}

function ParticipantRow({
  member,
  you,
  checked,
  disabled,
  onToggle,
  split,
  share,
  currency,
  symbol,
  exactValue,
  onExact,
  reason,
  override,
}: {
  member: Member;
  you: boolean;
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
  split: SplitType;
  share: number | undefined;
  currency: string;
  symbol: string;
  exactValue: string;
  onExact: (v: string) => void;
  reason?: string;
  override?: boolean;
}) {
  return (
    <li className={cn("flex items-center gap-3 px-3 py-2", disabled && "opacity-55")}>
      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
        <input
          type="checkbox"
          className="size-5 accent-[var(--primary)]"
          checked={checked}
          disabled={disabled}
          onChange={onToggle}
        />
        <MemberAvatar member={member} size="sm" />
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium">
            {member.display_name}
            {you && <span className="text-muted-foreground"> (you)</span>}
          </span>
          {reason && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              {reason}
              {override && (
                <span className="inline-flex items-center gap-0.5 font-medium text-primary">
                  <ShieldCheck className="size-3" /> included by admin
                </span>
              )}
            </span>
          )}
        </span>
      </label>
      {split === "exact" && checked ? (
        <div className="flex w-28 items-center gap-1 rounded-lg border border-input bg-background px-2 dark:bg-input/30">
          <span className="text-sm text-muted-foreground">{symbol}</span>
          <input
            inputMode="decimal"
            aria-label={`Amount for ${member.display_name}`}
            className="money h-9 w-full bg-transparent text-right text-sm outline-none"
            placeholder="0"
            value={exactValue}
            onChange={(e) => onExact(e.target.value.replace(/[^\d.,]/g, ""))}
          />
        </div>
      ) : checked && share != null ? (
        <span className="money text-sm text-muted-foreground">{formatMoney(share, currency)}</span>
      ) : null}
    </li>
  );
}
