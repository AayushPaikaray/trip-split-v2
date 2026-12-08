"use client";

import { useState } from "react";
import { toast } from "sonner";
import { MapPin, MapPinOff, Sparkles } from "lucide-react";
import { AppSheet, BusyButton, Chip, Field, MODE_ICON, NativeSelect, inputClass } from "@/components/common";
import { Button } from "@/components/ui/button";
import { useTrip } from "@/components/trip/TripProvider";
import { aiPost } from "@/lib/aiClient";
import { addStopsBulk, type StopFields } from "@/lib/api";
import { errorMessage } from "@/lib/errors";
import { MODE_LABEL, fromLocalInput } from "@/lib/format";
import { addDays, daysBetweenInclusive } from "@/lib/trip/dates";
import type { TravelMode } from "@/lib/types";
import { cn } from "@/lib/utils";

interface DraftStop {
  name: string;
  region: string;
  nights: number;
  mode_from_prev: TravelMode;
  note: string;
  lat: number | null;
  lng: number | null;
  picked: boolean;
}

const STYLES = ["heritage", "food", "nature", "relaxed pace", "on a budget"];

/** Asks Gemini for intermediate stops, lets the user choose, then adds them in one go. */
export function RouteDraftSheet({ onClose }: { onClose: () => void }) {
  const t = useTrip();
  const first = t.stops[0];
  const last = t.stops[t.stops.length - 1];
  const days = daysBetweenInclusive(t.trip.start_date, t.trip.end_date);
  const [prompt, setPrompt] = useState(`${days} days from ${first?.name} to ${last?.name}`);
  const [styles, setStyles] = useState<string[]>([]);
  const [afterId, setAfterId] = useState(first?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState<DraftStop[] | null>(null);

  async function generate() {
    setBusy(true);
    setFailed(false);
    try {
      const res = await aiPost<{ stops: Omit<DraftStop, "lat" | "lng" | "picked">[] }>("/api/draft-route", {
        prompt: [prompt.trim(), styles.length ? `Style: ${styles.join(", ")}` : ""].filter(Boolean).join(". "),
        origin: first?.name,
        destination: last?.name,
        startDate: t.trip.start_date,
        endDate: t.trip.end_date,
        existingStops: t.stops.map((s) => s.name),
      });
      const located = await Promise.all(
        res.stops.map(async (s) => {
          try {
            const r = await fetch(`/api/geocode?q=${encodeURIComponent(`${s.name}, ${s.region}`)}`);
            const json = (await r.json()) as { places?: { lat: number; lng: number }[] };
            const hit = json.places?.[0];
            return { ...s, lat: hit?.lat ?? null, lng: hit?.lng ?? null, picked: true };
          } catch {
            return { ...s, lat: null, lng: null, picked: true };
          }
        }),
      );
      setDraft(located);
      if (located.length === 0) setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  async function add() {
    const picked = (draft ?? []).filter((d) => d.picked);
    if (picked.length === 0) return;
    setAdding(true);
    // Only propose dates when the route has none yet, so nothing existing is contradicted.
    const canDate = t.stops.every((s) => !s.arrive_at && !s.depart_at);
    let cursor = t.trip.start_date;
    const rows: StopFields[] = picked.map((d) => {
      const nights = Math.max(0, Math.min(14, Math.round(d.nights)));
      const row: StopFields = {
        name: d.name.slice(0, 80),
        lat: d.lat,
        lng: d.lng,
        mode_from_prev: d.mode_from_prev,
        notes: d.note ? d.note.slice(0, 1000) : null,
        stay_minutes: nights * 1440,
      };
      if (canDate) {
        const leave = addDays(cursor, nights);
        if (leave <= t.trip.end_date) {
          row.arrive_at = fromLocalInput(`${cursor}T14:00`, t.trip.timezone);
          row.depart_at = fromLocalInput(`${leave}T10:00`, t.trip.timezone);
          cursor = leave;
        }
      }
      return row;
    });
    try {
      await addStopsBulk(t.tripId, afterId || null, rows);
      await t.refresh();
      toast.success(`Added ${rows.length} ${rows.length === 1 ? "stop" : "stops"} to the route`);
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
      setAdding(false);
    }
  }

  const pickedCount = (draft ?? []).filter((d) => d.picked).length;

  return (
    <AppSheet
      open
      onOpenChange={(o) => !o && onClose()}
      title="Draft the route with AI"
      description="Get suggested stops between your start and end. Nothing is added until you choose."
      footer={
        draft && draft.length > 0 ? (
          <>
            <Button variant="outline" className="h-11" onClick={() => setDraft(null)}>
              Start over
            </Button>
            <BusyButton busy={adding} className="flex-1" disabled={pickedCount === 0} onClick={add}>
              Add {pickedCount} {pickedCount === 1 ? "stop" : "stops"}
            </BusyButton>
          </>
        ) : (
          <BusyButton busy={busy} className="flex-1" disabled={!prompt.trim()} onClick={generate}>
            <Sparkles className="size-4" /> Suggest stops
          </BusyButton>
        )
      }
    >
      {draft && draft.length > 0 ? (
        <div className="flex flex-col gap-3">
          <Field label="Insert after">
            <NativeSelect value={afterId} onChange={(e) => setAfterId(e.target.value)}>
              {t.stops.slice(0, -1).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <ul className="flex flex-col gap-2">
            {draft.map((d, i) => {
              const Icon = MODE_ICON[d.mode_from_prev];
              return (
                <li key={`${d.name}-${i}`}>
                  <label
                    className={cn(
                      "flex cursor-pointer items-start gap-3 rounded-xl border p-3",
                      d.picked ? "border-primary bg-secondary/50" : "opacity-70",
                    )}
                  >
                    <input
                      type="checkbox"
                      className="mt-1 size-5 accent-[var(--primary)]"
                      checked={d.picked}
                      onChange={() =>
                        setDraft((prev) => prev!.map((x, j) => (j === i ? { ...x, picked: !x.picked } : x)))
                      }
                    />
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-semibold">{d.name}</span>
                        <span className="text-xs text-muted-foreground">{d.region}</span>
                        {d.lat != null ? (
                          <MapPin className="size-3.5 text-success" aria-label="Found on the map" />
                        ) : (
                          <MapPinOff className="size-3.5 text-muted-foreground" aria-label="Not found on the map; added as text" />
                        )}
                      </span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1">
                          <Icon className="size-3.5" /> {MODE_LABEL[d.mode_from_prev]}
                        </span>
                        <span>
                          {d.nights} {d.nights === 1 ? "night" : "nights"}
                        </span>
                      </span>
                      {d.note && <span className="mt-1 block text-muted-foreground">{d.note}</span>}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          <p className="text-[11px] text-muted-foreground">
            AI suggestions. You can edit, reorder or delete any stop afterwards.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <Field label="What kind of trip?">
            <textarea
              className={cn(inputClass, "h-auto min-h-20 py-2")}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              maxLength={300}
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            {STYLES.map((s) => (
              <Chip
                key={s}
                selected={styles.includes(s)}
                onClick={() => setStyles((p) => (p.includes(s) ? p.filter((x) => x !== s) : [...p, s]))}
              >
                {s}
              </Chip>
            ))}
          </div>
          {failed && (
            <p className="rounded-xl bg-muted p-3 text-sm" role="status">
              Couldn&apos;t draft a route right now. Try again, or add stops yourself with the “+” buttons.
            </p>
          )}
        </div>
      )}
    </AppSheet>
  );
}
