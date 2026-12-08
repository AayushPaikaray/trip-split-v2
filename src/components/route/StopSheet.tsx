"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { AppSheet, BusyButton, Chip, Field, MODE_ICON, TextInput, inputClass } from "@/components/common";
import { Button } from "@/components/ui/button";
import { useTrip } from "@/components/trip/TripProvider";
import { ConflictDialog } from "@/components/trip/ConflictDialog";
import { PlaceSearch, type PlaceValue } from "./PlaceSearch";
import { SuggestionsPanel } from "./SuggestionsPanel";
import { addStop, deleteStop, updateStop, type StopFields, type TripBundle } from "@/lib/api";
import { errorMessage } from "@/lib/errors";
import { MODE_LABEL, dateTimeIn, fromLocalInput, toLocalInput } from "@/lib/format";
import { TRAVEL_MODES, type Stop, type TravelMode } from "@/lib/types";
import { cn } from "@/lib/utils";

export type StopSheetTarget =
  | { kind: "add"; afterStopId: string | null }
  | { kind: "edit"; stop: Stop };

export function StopSheet({ target, onClose }: { target: StopSheetTarget; onClose: () => void }) {
  const t = useTrip();
  const qc = useQueryClient();
  const tz = t.trip.timezone;
  const stop = target.kind === "edit" ? target.stop : null;
  const index = stop ? t.stops.findIndex((s) => s.id === stop.id) : -1;
  const isFirst = index === 0;
  const after =
    target.kind === "add" ? (t.stops.find((s) => s.id === target.afterStopId) ?? null) : null;
  const afterIdx = after ? t.stops.findIndex((s) => s.id === after.id) : -1;
  const successor = target.kind === "add" ? (t.stops[afterIdx + 1] ?? null) : null;
  const readOnly = !t.canWrite;

  const [place, setPlace] = useState<PlaceValue>({
    name: stop?.name ?? "",
    lat: stop?.lat ?? null,
    lng: stop?.lng ?? null,
  });
  const [arrive, setArrive] = useState(toLocalInput(stop?.arrive_at ?? null, tz));
  const [depart, setDepart] = useState(toLocalInput(stop?.depart_at ?? null, tz));
  const [stayHours, setStayHours] = useState(
    stop?.stay_minutes != null ? String(Math.round((stop.stay_minutes / 60) * 10) / 10) : "",
  );
  const [stayTouched, setStayTouched] = useState(false);
  const [notes, setNotes] = useState(stop?.notes ?? "");
  const [mode, setMode] = useState<TravelMode>(stop?.mode_from_prev ?? successor?.mode_from_prev ?? "car");
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [conflict, setConflict] = useState<Stop | null>(null);

  const arriveIso = fromLocalInput(arrive, tz);
  const departIso = fromLocalInput(depart, tz);
  const order = arriveIso && departIso && departIso < arriveIso ? "Departure is before arrival" : null;
  const nameError = place.name.trim() ? null : "Name the stop";
  const autoStay =
    arriveIso && departIso && !order
      ? Math.round((new Date(departIso).getTime() - new Date(arriveIso).getTime()) / 60000)
      : null;
  const stayMinutes =
    !stayTouched && autoStay != null
      ? autoStay
      : stayHours.trim() === ""
        ? null
        : Math.max(0, Math.round(Number(stayHours) * 60));
  const stayBad = stayMinutes != null && !Number.isFinite(stayMinutes);

  const prev = target.kind === "edit" ? (t.stops[index - 1] ?? null) : after;
  const overlap =
    arriveIso && prev?.depart_at && arriveIso < prev.depart_at
      ? `This is before the group leaves ${prev.name} (${dateTimeIn(prev.depart_at, tz)}).`
      : null;

  function fields(): StopFields {
    return {
      name: place.name.trim(),
      lat: place.lat,
      lng: place.lng,
      arrive_at: arriveIso,
      depart_at: departIso,
      stay_minutes: stayMinutes,
      notes: notes.trim() || null,
      mode_from_prev: mode,
    };
  }

  async function save(force = false) {
    setTried(true);
    if (nameError || order || stayBad) return;
    setBusy(true);
    try {
      if (target.kind === "add") {
        await addStop(t.tripId, target.afterStopId, fields());
        await t.refresh();
        toast.success(`${place.name.trim()} added to the route`);
        onClose();
      } else {
        const res = await updateStop(target.stop.id, fields(), force ? null : target.stop.version);
        await t.refresh();
        if (res) {
          toast.success("Stop updated");
          onClose();
        } else {
          // Read the freshest copy from the cache that was just refreshed.
          const latest = qc
            .getQueryData<TripBundle>(["trip", t.tripId])
            ?.stops.find((s) => s.id === target.stop.id);
          if (force || !latest) {
            toast.error("This stop was deleted by someone else.");
            onClose();
          } else setConflict(latest);
        }
      }
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!stop) return;
    setBusy(true);
    const ok = await t.act(() => deleteStop(stop.id), `${stop.name} removed`);
    setBusy(false);
    if (ok) onClose();
  }

  const title =
    target.kind === "add"
      ? after
        ? successor
          ? `Add a stop between ${after.name} and ${successor.name}`
          : `Add a stop after ${after.name}`
        : "Add a first stop"
      : readOnly
        ? stop!.name
        : "Edit stop";
  const fromName = prev?.name;

  return (
    <>
      <AppSheet
        open
        onOpenChange={(o) => !o && onClose()}
        title={title}
        footer={
          readOnly ? undefined : (
            <>
              {stop &&
                t.stops.length > 2 &&
                (confirmDelete ? (
                  <Button variant="destructive" className="h-11" disabled={busy} onClick={remove}>
                    Confirm delete
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    size="icon-lg"
                    className="size-11"
                    aria-label="Delete stop"
                    onClick={() => setConfirmDelete(true)}
                  >
                    <Trash2 />
                  </Button>
                ))}
              <BusyButton busy={busy} className="flex-1" onClick={() => save()}>
                {target.kind === "add" ? "Add stop" : "Save changes"}
              </BusyButton>
            </>
          )
        }
      >
        <fieldset disabled={readOnly} className="flex flex-col gap-4">
          <Field label="Place" error={tried ? nameError : null}>
            <PlaceSearch value={place} onChange={setPlace} autoFocus={target.kind === "add"} />
          </Field>

          {!isFirst && (fromName || target.kind === "add") && (
            <div>
              <p className="mb-1.5 text-sm font-medium">
                How do you get here{fromName ? ` from ${fromName}` : ""}?
              </p>
              <div className="flex flex-wrap gap-2">
                {TRAVEL_MODES.map((m) => {
                  const Icon = MODE_ICON[m];
                  return (
                    <Chip key={m} selected={mode === m} onClick={() => setMode(m)}>
                      <Icon className="size-4" /> {MODE_LABEL[m]}
                    </Chip>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Arrive" error={overlap}>
              <TextInput type="datetime-local" value={arrive} onChange={(e) => setArrive(e.target.value)} />
            </Field>
            <Field label="Depart" error={order}>
              <TextInput type="datetime-local" value={depart} min={arrive || undefined} onChange={(e) => setDepart(e.target.value)} />
            </Field>
          </div>
          <Field
            label="Length of stay (hours)"
            hint={autoStay != null && !stayTouched ? "Worked out from the two times above" : "Optional"}
          >
            <TextInput
              inputMode="decimal"
              value={!stayTouched && autoStay != null ? String(Math.round((autoStay / 60) * 10) / 10) : stayHours}
              onChange={(e) => {
                setStayTouched(true);
                setStayHours(e.target.value.replace(/[^\d.]/g, ""));
              }}
              placeholder="48"
            />
          </Field>
          <Field label="Notes">
            <textarea
              className={cn(inputClass, "h-auto min-h-20 py-2")}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={1000}
              placeholder="Hotel name, things to book, who's meeting you there…"
            />
          </Field>
        </fieldset>
        {stop && (
          <div className="mt-4">
            <SuggestionsPanel stop={stop} />
          </div>
        )}
      </AppSheet>

      <ConflictDialog
        open={Boolean(conflict)}
        who="Someone"
        what="this stop"
        theirs={
          conflict
            ? [
                ["Place", conflict.name],
                ["Arrive", conflict.arrive_at ? dateTimeIn(conflict.arrive_at, tz) : ""],
                ["Depart", conflict.depart_at ? dateTimeIn(conflict.depart_at, tz) : ""],
                ["Notes", conflict.notes ?? ""],
              ]
            : []
        }
        mine={[
          ["Place", place.name],
          ["Arrive", arriveIso ? dateTimeIn(arriveIso, tz) : ""],
          ["Depart", departIso ? dateTimeIn(departIso, tz) : ""],
          ["Notes", notes],
        ]}
        onKeepMine={() => {
          setConflict(null);
          save(true);
        }}
        onUseTheirs={() => {
          setConflict(null);
          onClose();
        }}
      />
    </>
  );
}
