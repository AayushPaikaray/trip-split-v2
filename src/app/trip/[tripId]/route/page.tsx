"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  GripVertical,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Plus,
  Sparkles,
  StickyNote,
  Wallet,
} from "lucide-react";
import { AppSheet, Chip, MODE_ICON } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useTrip } from "@/components/trip/TripProvider";
import { StopSheet, type StopSheetTarget } from "@/components/route/StopSheet";
import { RouteDraftSheet } from "@/components/route/RouteDraftSheet";
import { WeatherChip } from "@/components/route/WeatherChip";
import { moveStop, updateStop } from "@/lib/api";
import { formatMoneyCompact } from "@/lib/currency";
import { MODE_LABEL, dateTimeIn } from "@/lib/format";
import { formatDistance, formatDuration, type LegEstimate } from "@/lib/geo/estimate";
import { totalDistanceKm, useLegEstimates } from "@/hooks/useLegEstimates";
import { useAiEnabled } from "@/hooks/useAiEnabled";
import { TRAVEL_MODES, type Stop, type TravelMode } from "@/lib/types";
import { cn } from "@/lib/utils";

const RouteMap = dynamic(() => import("@/components/route/RouteMap"), {
  ssr: false,
  loading: () => <Skeleton className="h-full w-full rounded-none" />,
});

function stayLabel(min: number | null): string | null {
  if (min == null || min <= 0) return null;
  const d = Math.floor(min / 1440);
  const h = Math.round((min % 1440) / 60);
  if (d > 0 && h > 0) return `${d} d ${h} h`;
  if (d > 0) return d === 1 ? "1 day" : `${d} days`;
  return `${h} h`;
}

export default function RoutePage() {
  const t = useTrip();
  const ai = useAiEnabled();
  const [order, setOrder] = useState<string[] | null>(null);
  const [sheet, setSheet] = useState<StopSheetTarget | null>(null);
  const [modeFor, setModeFor] = useState<Stop | null>(null);
  const [draft, setDraft] = useState(false);
  const [mapMode, setMapMode] = useState<"route" | "spend">("route");
  const [mapBig, setMapBig] = useState(false);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("draft") === "1") {
      setDraft(true);
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  // While a move is in flight, show the order the user dropped.
  const stops = useMemo(() => {
    if (!order) return t.stops;
    const byId = new Map(t.stops.map((s) => [s.id, s]));
    const out = order.map((id) => byId.get(id)).filter((s): s is Stop => Boolean(s));
    return out.length === t.stops.length ? out : t.stops;
  }, [order, t.stops]);

  const legs = useLegEstimates(stops);
  const totalKm = totalDistanceKm(legs);
  const totalMin = legs.reduce((s, l) => s + (l?.durationMin ?? 0), 0);
  const unlocated = stops.filter((s) => s.lat == null || s.lng == null).length;

  const spendByStop = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of t.expenses) {
      if (e.stop_id) map.set(e.stop_id, (map.get(e.stop_id) ?? 0) + e.amount_minor);
    }
    return map;
  }, [t.expenses]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  async function move(from: number, to: number) {
    if (from === to || to < 0 || to >= stops.length) return;
    const next = arrayMove(stops, from, to);
    setOrder(next.map((s) => s.id));
    const after = to > 0 ? next[to - 1].id : null;
    await t.act(() => moveStop(stops[from].id, after));
    setOrder(null);
  }

  function onDragEnd(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return;
    const from = stops.findIndex((s) => s.id === e.active.id);
    const to = stops.findIndex((s) => s.id === e.over!.id);
    if (from >= 0 && to >= 0) move(from, to);
  }

  async function setMode(stop: Stop, mode: TravelMode) {
    setModeFor(null);
    if (mode === stop.mode_from_prev) return;
    await t.act(async () => {
      const res = await updateStop(stop.id, { mode_from_prev: mode }, null);
      if (!res) throw new Error("This stop was removed by someone else.");
    }, `Now going by ${MODE_LABEL[mode].toLowerCase()}`);
  }

  const modeFrom = modeFor ? stops[stops.findIndex((s) => s.id === modeFor.id) - 1] : null;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-heading text-lg font-bold">Route</h2>
            <p className="money text-xs text-muted-foreground">
              {stops.length} stops
              {totalKm != null && ` · ${formatDistance(totalKm)} · about ${formatDuration(totalMin)} of travel`}
            </p>
          </div>
          {ai && t.canWrite && (
            <Button variant="outline" size="lg" onClick={() => setDraft(true)} data-tour="ai-draft">
              <Sparkles className="text-brand" /> Draft with AI
            </Button>
          )}
        </div>

        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={stops.map((s) => s.id)} strategy={verticalListSortingStrategy}>
            <ol className="flex flex-col" data-tour="timeline">
              {stops.map((s, i) => (
                <li key={s.id}>
                  {i > 0 && (
                    <Leg
                      stop={s}
                      estimate={legs[i]}
                      canWrite={t.canWrite}
                      onMode={() => setModeFor(s)}
                      onInsert={() => setSheet({ kind: "add", afterStopId: stops[i - 1].id })}
                      tourTargets={i === 1}
                    />
                  )}
                  <StopCard
                    stop={s}
                    index={i}
                    count={stops.length}
                    timeZone={t.trip.timezone}
                    spend={spendByStop.get(s.id) ?? 0}
                    currency={t.currency}
                    tripId={t.tripId}
                    canWrite={t.canWrite}
                    onOpen={() => setSheet({ kind: "edit", stop: s })}
                    onMove={(dir) => move(i, i + dir)}
                  />
                </li>
              ))}
            </ol>
          </SortableContext>
        </DndContext>

        {t.canWrite && (
          <Button
            variant="outline"
            className="h-11 border-dashed"
            onClick={() => setSheet({ kind: "add", afterStopId: stops[stops.length - 1]?.id ?? null })}
          >
            <Plus /> Add a stop at the end
          </Button>
        )}
        {stops.length === 2 && t.canWrite && (
          <p className="rounded-xl bg-secondary/60 p-3 text-sm text-secondary-foreground">
            Tip: use the “+” between two stops to add places along the way. Tap a travel chip to change
            how you get there.
          </p>
        )}
      </div>

      <section
        className={cn(
          "order-first overflow-hidden rounded-2xl border bg-card shadow-sm lg:sticky lg:top-20 lg:order-none lg:h-[calc(100dvh-7rem)]",
          mapBig ? "fixed inset-0 z-40 rounded-none" : "h-56",
        )}
        aria-label="Route map"
      >
        <div className="relative h-full">
          <RouteMap stops={stops} expenses={t.expenses} currency={t.currency} mode={mapMode} tripId={t.tripId} />
          <div className="absolute top-2 right-2 z-[500] flex gap-1.5">
            <div className="inline-flex rounded-lg bg-card p-0.5 shadow" role="group" aria-label="Map shows">
              {(["route", "spend"] as const).map((m) => (
                <button
                  key={m}
                  aria-pressed={mapMode === m}
                  onClick={() => setMapMode(m)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium",
                    mapMode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground",
                  )}
                >
                  {m === "route" ? <MapIcon className="size-3.5" /> : <Wallet className="size-3.5" />}
                  {m === "route" ? "Route" : "Spend"}
                </button>
              ))}
            </div>
            <button
              className="inline-flex size-8 items-center justify-center rounded-lg bg-card shadow lg:hidden"
              aria-label={mapBig ? "Shrink map" : "Expand map"}
              onClick={() => setMapBig((v) => !v)}
            >
              {mapBig ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
            </button>
          </div>
          {unlocated > 0 && (
            <p className="absolute bottom-2 left-2 z-[500] rounded-lg bg-card/95 px-2 py-1 text-xs text-muted-foreground shadow">
              {unlocated} {unlocated === 1 ? "stop has" : "stops have"} no map location
            </p>
          )}
        </div>
      </section>

      {sheet && (
        <StopSheet
          key={sheet.kind === "edit" ? sheet.stop.id : `add-${sheet.afterStopId}`}
          target={sheet}
          onClose={() => setSheet(null)}
        />
      )}
      {draft && <RouteDraftSheet onClose={() => setDraft(false)} />}

      <AppSheet
        open={Boolean(modeFor)}
        onOpenChange={(o) => !o && setModeFor(null)}
        title={modeFor ? `${modeFrom?.name ?? "Previous stop"} → ${modeFor.name}` : "Travel mode"}
        description="How is the group travelling on this leg?"
      >
        <div className="grid grid-cols-2 gap-2">
          {modeFor &&
            TRAVEL_MODES.map((m) => {
              const Icon = MODE_ICON[m];
              return (
                <Chip
                  key={m}
                  selected={modeFor.mode_from_prev === m}
                  onClick={() => setMode(modeFor, m)}
                  className="h-12 justify-center rounded-xl"
                >
                  <Icon className="size-5" /> {MODE_LABEL[m]}
                </Chip>
              );
            })}
        </div>
      </AppSheet>
    </div>
  );
}

function Leg({
  stop,
  estimate,
  canWrite,
  onMode,
  onInsert,
  tourTargets,
}: {
  stop: Stop;
  estimate: LegEstimate | null;
  canWrite: boolean;
  onMode: () => void;
  onInsert: () => void;
  tourTargets: boolean;
}) {
  const Icon = MODE_ICON[stop.mode_from_prev];
  return (
    <div className="relative ml-[1.35rem] flex items-center gap-2 border-l-2 border-dashed border-primary/30 py-2 pl-5">
      <button
        disabled={!canWrite}
        onClick={onMode}
        data-tour={tourTargets ? "leg-chip" : undefined}
        className="inline-flex min-h-9 items-center gap-1.5 rounded-full border bg-card px-3 text-xs font-medium shadow-sm transition-colors enabled:hover:bg-muted"
        aria-label={`Travel mode: ${MODE_LABEL[stop.mode_from_prev]}. ${canWrite ? "Tap to change." : ""}`}
      >
        <Icon className="size-4 text-primary" />
        {MODE_LABEL[stop.mode_from_prev]}
        {estimate && (
          <span className="money text-muted-foreground">
            · {formatDistance(estimate.distanceKm)} · {estimate.approx ? "~" : ""}
            {formatDuration(estimate.durationMin)}
          </span>
        )}
      </button>
      {canWrite && (
        <button
          onClick={onInsert}
          data-tour={tourTargets ? "insert-stop" : undefined}
          className="inline-flex size-9 items-center justify-center rounded-full border border-dashed bg-card text-primary transition-colors hover:bg-secondary"
          aria-label={`Add a stop before ${stop.name}`}
          title="Add a stop here"
        >
          <Plus className="size-4" />
        </button>
      )}
    </div>
  );
}

function StopCard({
  stop,
  index,
  count,
  timeZone,
  spend,
  currency,
  tripId,
  canWrite,
  onOpen,
  onMove,
}: {
  stop: Stop;
  index: number;
  count: number;
  timeZone: string;
  spend: number;
  currency: string;
  tripId: string;
  canWrite: boolean;
  onOpen: () => void;
  onMove: (dir: -1 | 1) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: stop.id,
    disabled: !canWrite,
  });
  const stay = stayLabel(stop.stay_minutes);
  const role = index === 0 ? "Start" : index === count - 1 ? "End" : null;

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "flex items-stretch gap-2 rounded-2xl border bg-card p-2 shadow-sm",
        isDragging && "relative z-10 shadow-lg ring-2 ring-primary/40",
      )}
    >
      <span className="mt-1.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary font-heading text-sm font-bold text-primary-foreground">
        {index + 1}
      </span>
      <button className="min-w-0 flex-1 rounded-lg px-1 py-1 text-left" onClick={onOpen}>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="truncate font-heading font-semibold">{stop.name}</span>
          {role && (
            <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-secondary-foreground">
              {role}
            </span>
          )}
          <WeatherChip stop={stop} timeZone={timeZone} />
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <CalendarClock className="size-3.5" />
            {stop.arrive_at || stop.depart_at
              ? `${stop.arrive_at ? dateTimeIn(stop.arrive_at, timeZone) : "…"} → ${stop.depart_at ? dateTimeIn(stop.depart_at, timeZone) : "…"}`
              : canWrite
                ? "Add dates"
                : "No dates yet"}
          </span>
          {stay && <span>Stay {stay}</span>}
        </span>
        {stop.notes && (
          <span className="mt-1 flex items-start gap-1 text-xs text-muted-foreground">
            <StickyNote className="mt-0.5 size-3.5 shrink-0" />
            <span className="line-clamp-2">{stop.notes}</span>
          </span>
        )}
        {spend > 0 && (
          <Link
            href={`/trip/${tripId}/expenses?stop=${stop.id}`}
            onClick={(e) => e.stopPropagation()}
            className="money mt-1.5 inline-flex items-center gap-1 rounded-full bg-brand/15 px-2 py-0.5 text-xs font-medium text-foreground"
          >
            <Wallet className="size-3.5" /> {formatMoneyCompact(spend, currency)} spent here
          </Link>
        )}
      </button>
      {canWrite && (
        <div className="flex shrink-0 flex-col items-center justify-center">
          <button
            className="rounded p-1 text-muted-foreground hover:text-foreground disabled:opacity-25"
            disabled={index === 0}
            onClick={() => onMove(-1)}
            aria-label={`Move ${stop.name} up`}
          >
            <ArrowUp className="size-4" />
          </button>
          <button
            className="cursor-grab touch-none rounded p-1 text-muted-foreground hover:text-foreground active:cursor-grabbing"
            aria-label={`Drag to reorder ${stop.name}`}
            {...attributes}
            {...listeners}
          >
            <GripVertical className="size-5" />
          </button>
          <button
            className="rounded p-1 text-muted-foreground hover:text-foreground disabled:opacity-25"
            disabled={index === count - 1}
            onClick={() => onMove(1)}
            aria-label={`Move ${stop.name} down`}
          >
            <ArrowDown className="size-4" />
          </button>
        </div>
      )}
    </div>
  );
}
