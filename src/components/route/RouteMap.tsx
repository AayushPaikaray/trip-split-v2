"use client";

import { useEffect, useMemo } from "react";
import Link from "next/link";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { CircleMarker, MapContainer, Marker, Polyline, Popup, TileLayer, Tooltip, useMap } from "react-leaflet";
import { formatMoney, formatMoneyCompact } from "@/lib/currency";
import { CATEGORY_LABEL } from "@/lib/format";
import { EXPENSE_CATS, type Expense, type Stop, type TravelMode } from "@/lib/types";

const DASH: Record<TravelMode, string | undefined> = {
  car: undefined,
  bus: undefined,
  bike: undefined,
  train: "10 8",
  flight: "2 10",
  walk: "2 6",
};

function numberIcon(n: number) {
  return L.divIcon({
    className: "",
    html: `<div style="width:28px;height:28px;border-radius:9999px;background:#1e1b6b;color:#fff;display:flex;align-items:center;justify-content:center;font:700 13px system-ui;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4)">${n}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

function Fit({ points }: { points: [number, number][] }) {
  const map = useMap();
  const key = points.map((p) => p.join(",")).join("|");
  useEffect(() => {
    if (points.length === 0) return;
    if (points.length === 1) map.setView(points[0], 9);
    else map.fitBounds(L.latLngBounds(points), { padding: [36, 36] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, map]);
  return null;
}

export default function RouteMap({
  stops,
  expenses,
  currency,
  mode,
  tripId,
  className,
}: {
  stops: Stop[];
  expenses: Expense[];
  currency: string;
  mode: "route" | "spend";
  tripId: string;
  className?: string;
}) {
  const located = stops
    .map((s, i) => ({ s, n: i + 1 }))
    .filter(({ s }) => s.lat != null && s.lng != null);
  const points = located.map(({ s }) => [s.lat!, s.lng!] as [number, number]);

  const spend = useMemo(() => {
    const map = new Map<string, { total: number; cats: Record<string, number> }>();
    for (const e of expenses) {
      if (!e.stop_id) continue;
      const row = map.get(e.stop_id) ?? { total: 0, cats: {} };
      row.total += e.amount_minor;
      row.cats[e.category] = (row.cats[e.category] ?? 0) + e.amount_minor;
      map.set(e.stop_id, row);
    }
    return map;
  }, [expenses]);
  const maxSpend = Math.max(1, ...[...spend.values()].map((v) => v.total));

  // Consecutive located stops are joined; a stop without a pin breaks the line.
  const segments: { from: Stop; to: Stop }[] = [];
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1];
    const b = stops[i];
    if (a.lat != null && a.lng != null && b.lat != null && b.lng != null) segments.push({ from: a, to: b });
  }

  return (
    <MapContainer
      center={points[0] ?? [22.5, 79]}
      zoom={5}
      scrollWheelZoom={false}
      className={className}
      style={{ height: "100%", width: "100%" }}
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <Fit points={points} />
      {segments.map(({ from, to }) => (
        <Polyline
          key={`${from.id}-${to.id}-${to.mode_from_prev}`}
          positions={[
            [from.lat!, from.lng!],
            [to.lat!, to.lng!],
          ]}
          pathOptions={{
            color: "#3b2fb5",
            weight: 4,
            opacity: mode === "spend" ? 0.35 : 0.85,
            dashArray: DASH[to.mode_from_prev],
          }}
        />
      ))}
      {located.map(({ s, n }) => {
        const sp = spend.get(s.id);
        if (mode === "spend") {
          const radius = sp ? Math.max(14, Math.min(44, 44 * Math.sqrt(sp.total / maxSpend))) : 6;
          return (
            <CircleMarker
              key={`spend-${s.id}`}
              center={[s.lat!, s.lng!]}
              radius={radius}
              pathOptions={{ color: "#f58a1f", fillColor: "#f58a1f", fillOpacity: sp ? 0.55 : 0.25, weight: 2 }}
            >
              <Tooltip permanent direction="center" className="!border-0 !bg-transparent !shadow-none">
                <span style={{ font: "700 11px system-ui", color: "#1e1b6b" }}>
                  {sp ? formatMoneyCompact(sp.total, currency) : s.name}
                </span>
              </Tooltip>
              <Popup>
                <div style={{ minWidth: 150 }}>
                  <strong>{s.name}</strong>
                  {sp ? (
                    <>
                      <div>{formatMoney(sp.total, currency)} spent</div>
                      <ul style={{ margin: "6px 0", padding: 0, listStyle: "none" }}>
                        {EXPENSE_CATS.filter((c) => sp.cats[c]).map((c) => (
                          <li key={c} style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                            <span>{CATEGORY_LABEL[c]}</span>
                            <span>{formatMoney(sp.cats[c], currency)}</span>
                          </li>
                        ))}
                      </ul>
                      <Link href={`/trip/${tripId}/expenses?stop=${s.id}`}>View expenses</Link>
                    </>
                  ) : (
                    <div>No spending tagged here yet.</div>
                  )}
                </div>
              </Popup>
            </CircleMarker>
          );
        }
        return (
          <Marker key={s.id} position={[s.lat!, s.lng!]} icon={numberIcon(n)}>
            <Popup>
              <strong>
                {n}. {s.name}
              </strong>
              {sp && <div>{formatMoney(sp.total, currency)} spent here</div>}
            </Popup>
          </Marker>
        );
      })}
    </MapContainer>
  );
}
