"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Sparkles } from "lucide-react";
import { AppSheet, BusyButton, Field, NativeSelect, TextInput } from "@/components/common";
import { PlaceSearch, type PlaceValue } from "@/components/route/PlaceSearch";
import { createTrip } from "@/lib/api";
import { CURRENCIES, toMinor } from "@/lib/currency";
import { errorMessage } from "@/lib/errors";
import { addDays, todayInTz } from "@/lib/trip/dates";
import { ensureSignedIn, recalledName, rememberName } from "@/hooks/useSession";
import { useAiEnabled } from "@/hooks/useAiEnabled";

const empty: PlaceValue = { name: "", lat: null, lng: null };

export function CreateTripSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const router = useRouter();
  const ai = useAiEnabled();
  const tz =
    typeof Intl !== "undefined"
      ? Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata"
      : "Asia/Kolkata";
  const today = todayInTz(tz);

  const [name, setName] = useState("");
  const [origin, setOrigin] = useState<PlaceValue>(empty);
  const [destination, setDestination] = useState<PlaceValue>(empty);
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(addDays(today, 4));
  const [currency, setCurrency] = useState("INR");
  const [budget, setBudget] = useState("");
  const [me, setMe] = useState(() => recalledName());
  const [draft, setDraft] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);

  const budgetMinor = budget.trim() ? toMinor(budget, currency) : null;
  const errors = {
    name: name.trim() ? null : "Give the trip a name",
    origin: origin.name.trim() ? null : "Where does the trip start?",
    destination: destination.name.trim() ? null : "Where does it end?",
    dates: end >= start ? null : "The end date is before the start date",
    me: me.trim() ? null : "Enter your name",
    budget:
      budget.trim() && (budgetMinor == null || budgetMinor <= 0)
        ? "Enter a valid amount"
        : null,
  };
  const valid = Object.values(errors).every((e) => !e);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    if (!valid) return;
    setBusy(true);
    try {
      await ensureSignedIn();
      rememberName(me.trim());
      const id = await createTrip({
        name: name.trim(),
        origin: origin.name.trim(),
        destination: destination.name.trim(),
        start,
        end,
        currency,
        timezone: tz,
        displayName: me.trim(),
        originGeo: origin.lat != null && origin.lng != null ? { lat: origin.lat, lng: origin.lng } : null,
        destGeo:
          destination.lat != null && destination.lng != null
            ? { lat: destination.lat, lng: destination.lng }
            : null,
        budgetMinor,
      });
      router.push(`/trip/${id}/route${draft ? "?draft=1" : ""}`);
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  }

  const show = (k: keyof typeof errors) => (tried ? errors[k] : null);

  return (
    <AppSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Create a trip"
      description="You'll be the trip admin. Invite the others with a link afterwards."
      footer={
        <BusyButton busy={busy} className="flex-1" type="submit" form="create-trip">
          Create trip
        </BusyButton>
      }
    >
      <form id="create-trip" onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Trip name" error={show("name")}>
          <TextInput
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Rajasthan Trip"
            maxLength={80}
            autoFocus
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Starting from" error={show("origin")}>
            <PlaceSearch value={origin} onChange={setOrigin} placeholder="Delhi" />
          </Field>
          <Field label="Final destination" error={show("destination")}>
            <PlaceSearch value={destination} onChange={setDestination} placeholder="Udaipur" />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Start date">
            <TextInput type="date" value={start} onChange={(e) => setStart(e.target.value)} required />
          </Field>
          <Field label="End date" error={show("dates")}>
            <TextInput type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} required />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Currency">
            <NativeSelect value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} · {c.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Budget per person" hint="Optional" error={show("budget")}>
            <TextInput
              inputMode="decimal"
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              placeholder="8000"
            />
          </Field>
        </div>
        <Field label="Your name" error={show("me")}>
          <TextInput
            value={me}
            onChange={(e) => setMe(e.target.value)}
            placeholder="Aman"
            maxLength={40}
            autoComplete="given-name"
          />
        </Field>
        {ai && (
          <label className="flex items-start gap-3 rounded-xl border bg-secondary/60 p-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-[var(--primary)]"
              checked={draft}
              onChange={(e) => setDraft(e.target.checked)}
            />
            <span>
              <span className="flex items-center gap-1.5 font-medium">
                <Sparkles className="size-4 text-brand" /> Draft the stops with AI
              </span>
              <span className="text-muted-foreground">
                Get suggested stops between the two places. You choose what to keep.
              </span>
            </span>
          </label>
        )}
      </form>
    </AppSheet>
  );
}
