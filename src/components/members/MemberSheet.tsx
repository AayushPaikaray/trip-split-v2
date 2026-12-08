"use client";

import { useState } from "react";
import { toast } from "sonner";
import { LogOut, Undo2, UserMinus } from "lucide-react";
import { AppSheet, BusyButton, Field, NativeSelect, TextInput } from "@/components/common";
import { Button } from "@/components/ui/button";
import { useTrip } from "@/components/trip/TripProvider";
import {
  markLeft,
  markRejoined,
  removeMember,
  saveExpense,
  updateMember,
  type MemberFields,
} from "@/lib/api";
import { formatMoney } from "@/lib/currency";
import { errorMessage } from "@/lib/errors";
import { dateTimeIn, shortDate } from "@/lib/format";
import { splitEqual } from "@/lib/money";
import { todayInTz } from "@/lib/trip/dates";
import { isValidUpi } from "@/lib/upi";
import type { Member, MemberRole } from "@/lib/types";

/** Edit a member: name, UPI ID, and (admin) role and the dates they are charged for. */
export function MemberSheet({ member, onClose }: { member: Member; onClose: () => void }) {
  const t = useTrip();
  const mine = member.id === t.me!.id;
  const admin = t.isAdmin;
  const today = todayInTz(t.trip.timezone);

  const [name, setName] = useState(member.display_name);
  const [upi, setUpi] = useState(member.upi_id ?? "");
  const [role, setRole] = useState<MemberRole>(member.role);
  const [from, setFrom] = useState(member.active_from);
  const [until, setUntil] = useState(member.active_until ?? "");
  const [busy, setBusy] = useState(false);
  const [affected, setAffected] = useState<string[] | null>(null);

  const upiBad = upi.trim() !== "" && !isValidUpi(upi);
  const datesBad = until !== "" && until < from;
  const valid = Boolean(name.trim()) && !upiBad && !datesBad;
  const hasMoney =
    t.expenses.some((e) => e.paid_by === member.id || e.created_by === member.id) ||
    t.shares.some((s) => s.member_id === member.id) ||
    t.payments.some((p) => p.from_member === member.id || p.to_member === member.id);

  async function run(fn: () => Promise<{ affected_expense_ids: string[] } | void>, done: string) {
    setBusy(true);
    try {
      const res = await fn();
      await t.refresh();
      toast.success(done);
      const ids = res ? res.affected_expense_ids : [];
      if (ids.length > 0 && admin) setAffected(ids);
      else onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function save() {
    const fields: MemberFields = {};
    if (name.trim() !== member.display_name) fields.display_name = name.trim();
    if ((upi.trim() || null) !== member.upi_id) fields.upi_id = upi.trim() || null;
    if (admin) {
      if (role !== member.role) fields.role = role;
      if (from !== member.active_from) fields.active_from = from;
      if ((until || null) !== member.active_until) fields.active_until = until || null;
    }
    if (Object.keys(fields).length === 0) return onClose();
    return run(() => updateMember(member.id, fields), "Saved");
  }

  if (affected) {
    return <AffectedSheet member={member} expenseIds={affected} onClose={onClose} />;
  }

  return (
    <AppSheet
      open
      onOpenChange={(o) => !o && onClose()}
      title={mine ? "Your details" : member.display_name}
      description={`Joined ${dateTimeIn(member.joined_at, t.trip.timezone)}${member.user_id ? "" : " · added by the admin, no app yet"}`}
      footer={
        <BusyButton busy={busy} className="flex-1" disabled={!valid} onClick={save}>
          Save
        </BusyButton>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Name">
          <TextInput value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
        </Field>
        <Field
          label="UPI ID"
          hint="Optional. Lets people who owe this person pay with one tap."
          error={upiBad ? "That doesn't look like a UPI ID (name@bank)" : null}
        >
          <TextInput
            value={upi}
            onChange={(e) => setUpi(e.target.value)}
            placeholder="name@bank"
            autoCapitalize="none"
            autoCorrect="off"
          />
        </Field>

        {admin && !t.isClosed && (
          <>
            <Field label="Role">
              <NativeSelect value={role} onChange={(e) => setRole(e.target.value as MemberRole)}>
                <option value="member">Member</option>
                <option value="admin">Admin (manages people and settings)</option>
              </NativeSelect>
            </Field>
            <div className="rounded-xl border bg-muted/40 p-3">
              <p className="text-sm font-medium">Days on the trip</p>
              <p className="mb-3 text-xs text-muted-foreground">
                By default this person is only included in expenses dated inside this window.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <Field label="On trip from">
                  <TextInput type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} />
                </Field>
                <Field label="Last day" hint="Empty = still on the trip" error={datesBad ? "Before the first day" : null}>
                  <TextInput type="date" value={until} min={from} onChange={(e) => setUntil(e.target.value)} />
                </Field>
              </div>
            </div>
          </>
        )}

        {!t.isClosed && (admin || mine) && (
          <div className="flex flex-col gap-2 border-t pt-4">
            {member.active_until == null ? (
              <Button
                variant="outline"
                className="h-11"
                disabled={busy}
                onClick={() =>
                  run(
                    () => markLeft(member.id, today),
                    mine ? "You've left the trip" : `${member.display_name} marked as left`,
                  )
                }
              >
                <LogOut /> {mine ? "I'm leaving the trip today" : "Mark as left today"}
              </Button>
            ) : admin ? (
              <Button
                variant="outline"
                className="h-11"
                disabled={busy}
                onClick={() => run(() => markRejoined(member.id), `${member.display_name} is back on the trip`)}
              >
                <Undo2 /> Mark as rejoined
              </Button>
            ) : null}
            {admin && !mine && !hasMoney && (
              <Button
                variant="destructive"
                className="h-11"
                disabled={busy}
                onClick={() => run(() => removeMember(member.id), `${member.display_name} removed`)}
              >
                <UserMinus /> Remove from trip
              </Button>
            )}
            {admin && !mine && hasMoney && (
              <p className="text-xs text-muted-foreground">
                {member.display_name} has expenses or payments, so they can be marked as left but not removed.
              </p>
            )}
          </div>
        )}
      </div>
    </AppSheet>
  );
}

/** After a window change: expenses that now charge the member for days they weren't there. */
function AffectedSheet({
  member,
  expenseIds,
  onClose,
}: {
  member: Member;
  expenseIds: string[];
  onClose: () => void;
}) {
  const t = useTrip();
  const [busy, setBusy] = useState(false);
  const rows = expenseIds
    .map((id) => t.expenses.find((e) => e.id === id))
    .filter((e): e is NonNullable<typeof e> => Boolean(e))
    .map((e) => {
      const shares = t.shares.filter((s) => s.expense_id === e.id);
      const others = shares.filter((s) => s.member_id !== member.id);
      const auto = e.split === "equal" && others.length > 0 && e.amount_minor >= others.length;
      return { e, others, auto };
    });
  const fixable = rows.filter((r) => r.auto);
  const manual = rows.filter((r) => !r.auto);

  async function resplit() {
    setBusy(true);
    let done = 0;
    try {
      for (const { e, others } of fixable) {
        const people = others
          .map((s) => t.memberById.get(s.member_id))
          .filter((m): m is Member => Boolean(m));
        await saveExpense(
          t.tripId,
          {
            id: e.id,
            title: e.title,
            amount_minor: e.amount_minor,
            category: e.category,
            expense_date: e.expense_date,
            paid_by: e.paid_by,
            split: "equal",
            is_fixed_cost: e.is_fixed_cost,
            stop_id: e.stop_id,
            notes: e.notes,
          },
          splitEqual(e.amount_minor, people),
          e.version,
        );
        done++;
      }
      toast.success(`Re-split ${done} ${done === 1 ? "expense" : "expenses"}`);
    } catch (err) {
      toast.error(`${errorMessage(err)} (${done} of ${fixable.length} updated)`);
    }
    await t.refresh();
    setBusy(false);
    onClose();
  }

  return (
    <AppSheet
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${member.display_name} is still in ${rows.length} ${rows.length === 1 ? "expense" : "expenses"}`}
      description="These are dated outside their days on the trip. Nothing changes unless you choose to."
      footer={
        <>
          <Button variant="outline" className="h-11 flex-1" onClick={onClose}>
            Leave as is
          </Button>
          {fixable.length > 0 && (
            <BusyButton busy={busy} className="flex-1" onClick={resplit}>
              Remove &amp; re-split {fixable.length}
            </BusyButton>
          )}
        </>
      }
    >
      <ul className="divide-y rounded-xl border text-sm">
        {rows.map(({ e, auto }) => (
          <li key={e.id} className="flex items-center justify-between gap-3 px-3 py-2">
            <span className="min-w-0">
              <span className="block truncate font-medium">{e.title}</span>
              <span className="text-xs text-muted-foreground">
                {shortDate(e.expense_date)} · {auto ? "will be re-split equally among the others" : "needs a manual edit"}
              </span>
            </span>
            <span className="money shrink-0">{formatMoney(e.amount_minor, t.currency)}</span>
          </li>
        ))}
      </ul>
      {manual.length > 0 && (
        <p className="mt-3 text-xs text-muted-foreground">
          {manual.length} {manual.length === 1 ? "expense uses" : "expenses use"} exact amounts or only
          include {member.display_name}; edit those from the Expenses tab.
        </p>
      )}
    </AppSheet>
  );
}
