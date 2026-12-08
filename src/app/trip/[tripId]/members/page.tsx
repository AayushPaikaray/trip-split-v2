"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import {
  ChevronRight,
  Copy,
  History,
  Lock,
  LockOpen,
  Settings,
  Share2,
  UserPlus,
} from "lucide-react";
import { AppSheet, BusyButton, Field, MemberAvatar, TextInput } from "@/components/common";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useTrip } from "@/components/trip/TripProvider";
import { MemberSheet } from "@/components/members/MemberSheet";
import {
  addPlaceholderMember,
  closeTrip,
  fetchActivity,
  reopenTrip,
  updateTrip,
} from "@/lib/api";
import { fromMinor, toMinor } from "@/lib/currency";
import { dateTimeIn, relativeTime, shortDate } from "@/lib/format";
import { InstallPrompt } from "@/components/trip/InstallPrompt";
import type { Member } from "@/lib/types";

export default function MembersPage() {
  const t = useTrip();
  const router = useRouter();
  const [editing, setEditing] = useState<Member | null>(null);
  const [adding, setAdding] = useState(false);
  const [settings, setSettings] = useState(false);
  const [closing, setClosing] = useState(false);

  const activity = useQuery({
    queryKey: ["activity", t.tripId],
    queryFn: () => fetchActivity(t.tripId),
  });

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const link = `${origin}/join/${t.trip.join_code}`;

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copied`);
    } catch {
      toast.error("Couldn't copy. Select and copy it manually.");
    }
  }

  async function share() {
    try {
      if (navigator.share) {
        await navigator.share({ title: "TripSplit", text: `Join "${t.trip.name}" on TripSplit`, url: link });
      } else await copy(link, "Invite link");
    } catch {
      /* dismissed */
    }
  }

  function status(m: Member): string {
    if (m.active_until) return `Left after ${shortDate(m.active_until)}`;
    if (m.active_from <= t.trip.start_date) return "On the trip from the start";
    return `On the trip from ${shortDate(m.active_from)}`;
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="flex flex-col gap-4">
        <section className="rounded-2xl border bg-card p-4 shadow-sm">
          <h2 className="font-heading font-semibold">Invite people</h2>
          <p className="text-xs text-muted-foreground">
            Anyone with the link or code can join, even mid-trip. Their join time is recorded.
          </p>
          <div className="mt-3 flex items-center gap-4">
            <div className="rounded-xl bg-white p-2">
              <QRCodeSVG value={link} size={96} />
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <button
                className="money flex items-center justify-between rounded-xl border border-dashed px-3 py-2 font-heading text-2xl font-bold tracking-[0.3em]"
                onClick={() => copy(t.trip.join_code, "Join code")}
                aria-label={`Join code ${t.trip.join_code}, tap to copy`}
              >
                {t.trip.join_code}
                <Copy className="size-4 text-muted-foreground" />
              </button>
              <div className="flex gap-2">
                <Button variant="outline" className="h-10 flex-1" onClick={() => copy(link, "Invite link")}>
                  <Copy /> Copy link
                </Button>
                <Button className="h-10 flex-1" onClick={share}>
                  <Share2 /> Share
                </Button>
              </div>
            </div>
          </div>
        </section>

        <section className="rounded-2xl border bg-card p-2 shadow-sm" data-tour="members">
          <div className="flex items-center justify-between px-2 pt-2 pb-1">
            <h2 className="font-heading font-semibold">
              People <span className="text-muted-foreground">({t.members.length})</span>
            </h2>
            {t.isAdmin && !t.isClosed && (
              <Button variant="outline" size="lg" onClick={() => setAdding(true)}>
                <UserPlus /> Add person
              </Button>
            )}
          </div>
          <ul>
            {t.members.map((m) => {
              const mine = m.id === t.me!.id;
              const canOpen = t.isAdmin || mine;
              return (
                <li key={m.id}>
                  <button
                    className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition-colors enabled:hover:bg-muted"
                    disabled={!canOpen}
                    onClick={() => setEditing(m)}
                    data-tour={m.active_from > t.trip.start_date ? "late-joiner" : undefined}
                  >
                    <MemberAvatar member={m} className={m.active_until ? "opacity-50" : undefined} />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate font-medium">
                          {m.display_name}
                          {mine && <span className="text-muted-foreground"> (you)</span>}
                        </span>
                        {m.role === "admin" && <Badge variant="secondary">Admin</Badge>}
                        {!m.user_id && <Badge variant="outline">No app yet</Badge>}
                        {m.active_until && <Badge variant="outline">Left</Badge>}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {status(m)} · joined {dateTimeIn(m.joined_at, t.trip.timezone)}
                      </span>
                    </span>
                    {canOpen && <ChevronRight className="size-4 shrink-0 text-muted-foreground" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        {t.isAdmin && (
          <section className="rounded-2xl border bg-card p-4 shadow-sm" data-tour="trip-settings">
            <h2 className="mb-3 font-heading font-semibold">Trip settings</h2>
            <div className="flex flex-col gap-2 sm:flex-row">
              {!t.isClosed && (
                <Button variant="outline" className="h-11 flex-1" onClick={() => setSettings(true)}>
                  <Settings /> Edit details
                </Button>
              )}
              {t.isClosed ? (
                <Button
                  variant="outline"
                  className="h-11 flex-1"
                  onClick={() => t.act(() => reopenTrip(t.tripId), "Trip reopened")}
                >
                  <LockOpen /> Reopen trip
                </Button>
              ) : (
                <Button className="h-11 flex-1" onClick={() => setClosing(true)} data-tour="close-trip">
                  <Lock /> Close trip &amp; settle
                </Button>
              )}
            </div>
          </section>
        )}
        <InstallPrompt className="h-11" />
      </div>

      <section className="h-fit rounded-2xl border bg-card p-4 shadow-sm">
        <h2 className="mb-3 flex items-center gap-2 font-heading font-semibold">
          <History className="size-4" /> Activity
        </h2>
        {activity.isLoading ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        ) : activity.isError ? (
          <p className="text-sm text-muted-foreground">
            Couldn&apos;t load the activity.{" "}
            <button className="font-medium text-primary" onClick={() => activity.refetch()}>
              Retry
            </button>
          </p>
        ) : (activity.data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">Changes to the trip will show up here.</p>
        ) : (
          <ol className="flex flex-col gap-3">
            {activity.data!.map((a) => (
              <li key={a.id} className="flex gap-3 text-sm">
                <MemberAvatar member={a.member_id ? t.memberById.get(a.member_id) : null} size="sm" />
                <span className="min-w-0">
                  <span className="block">{a.summary}</span>
                  <span className="text-xs text-muted-foreground">{relativeTime(a.created_at)}</span>
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>

      {editing && (
        <MemberSheet key={editing.id} member={editing} onClose={() => setEditing(null)} />
      )}
      {adding && <AddPersonSheet onClose={() => setAdding(false)} />}
      {settings && <TripSettingsSheet onClose={() => setSettings(false)} />}

      <AppSheet
        open={closing}
        onOpenChange={setClosing}
        title="Close this trip?"
        description="Closing locks the route and expenses and shows everyone the final summary and payment plan. You can reopen it later."
        footer={
          <>
            <Button variant="outline" className="h-11 flex-1" onClick={() => setClosing(false)}>
              Not yet
            </Button>
            <BusyButton
              className="flex-1"
              onClick={async () => {
                const ok = await t.act(() => closeTrip(t.tripId), "Trip closed");
                if (ok) {
                  setClosing(false);
                  router.push(`/trip/${t.tripId}/summary`);
                }
              }}
            >
              <Lock className="size-4" /> Close trip
            </BusyButton>
          </>
        }
      >
        <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-muted-foreground">
          <li>{t.expenses.length} expenses will be locked.</li>
          <li>
            {t.transfers.length === 0
              ? "Everyone is already settled."
              : `${t.transfers.length} ${t.transfers.length === 1 ? "payment" : "payments"} will settle everything.`}
          </li>
          <li>People can still mark payments as paid.</li>
        </ul>
      </AppSheet>
    </div>
  );
}

function AddPersonSheet({ onClose }: { onClose: () => void }) {
  const t = useTrip();
  const [name, setName] = useState("");
  const [from, setFrom] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <AppSheet
      open
      onOpenChange={(o) => !o && onClose()}
      title="Add a person"
      description="For someone who doesn't have the app yet. They can claim this seat later from the invite link."
      footer={
        <BusyButton
          busy={busy}
          className="flex-1"
          disabled={!name.trim()}
          onClick={async () => {
            setBusy(true);
            const ok = await t.act(
              () => addPlaceholderMember(t.tripId, name.trim(), from || null),
              `${name.trim()} added`,
            );
            setBusy(false);
            if (ok) onClose();
          }}
        >
          Add person
        </BusyButton>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Name">
          <TextInput value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoFocus placeholder="Neha" />
        </Field>
        <Field label="On the trip from" hint="Leave empty for today. They're only charged from this date on.">
          <TextInput type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
      </div>
    </AppSheet>
  );
}

function TripSettingsSheet({ onClose }: { onClose: () => void }) {
  const t = useTrip();
  const [name, setName] = useState(t.trip.name);
  const [start, setStart] = useState(t.trip.start_date);
  const [end, setEnd] = useState(t.trip.end_date);
  const [budget, setBudget] = useState(
    t.trip.budget_per_person_minor ? fromMinor(t.trip.budget_per_person_minor, t.currency) : "",
  );
  const [busy, setBusy] = useState(false);
  const budgetMinor = budget.trim() ? toMinor(budget, t.currency) : null;
  const budgetBad = Boolean(budget.trim()) && (budgetMinor == null || budgetMinor <= 0);
  const valid = Boolean(name.trim()) && end >= start && !budgetBad;
  return (
    <AppSheet
      open
      onOpenChange={(o) => !o && onClose()}
      title="Trip details"
      footer={
        <BusyButton
          busy={busy}
          className="flex-1"
          disabled={!valid}
          onClick={async () => {
            setBusy(true);
            const ok = await t.act(
              () =>
                updateTrip(
                  t.tripId,
                  {
                    name: name.trim(),
                    start_date: start,
                    end_date: end,
                    budget_per_person_minor: budgetMinor,
                  },
                  t.trip.version,
                ),
              "Trip updated",
            );
            setBusy(false);
            if (ok) onClose();
          }}
        >
          Save
        </BusyButton>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Trip name">
          <TextInput value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Start date">
            <TextInput type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label="End date" error={end < start ? "Before the start date" : null}>
            <TextInput type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} />
          </Field>
        </div>
        <Field
          label={`Budget per person (${t.currency})`}
          hint="Optional. Late joiners get a share in proportion to their days."
          error={budgetBad ? "Enter a valid amount" : null}
        >
          <TextInput inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="No budget" />
        </Field>
      </div>
    </AppSheet>
  );
}
