"use client";

import { useQueries } from "@tanstack/react-query";
import {
  applyModeFactor,
  estimateLegOffline,
  isRoadMode,
  type LegEstimate,
} from "@/lib/geo/estimate";
import type { Stop } from "@/lib/types";

async function osrm(a: Stop, b: Stop): Promise<{ distance: number; duration: number }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=false`;
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error("osrm");
    const json = (await res.json()) as { routes?: { distance: number; duration: number }[] };
    const r = json.routes?.[0];
    if (!r) throw new Error("osrm");
    return { distance: r.distance, duration: r.duration };
  } finally {
    clearTimeout(timer);
  }
}

const located = (s: Stop) => s.lat != null && s.lng != null;

/**
 * Estimate for the leg arriving at each stop (index-aligned with `stops`;
 * index 0 and legs without coordinates are null). Road modes use OSRM and
 * fall back to a straight-line estimate when it is unreachable.
 */
export function useLegEstimates(stops: Stop[]): (LegEstimate | null)[] {
  const results = useQueries({
    queries: stops.map((s, i) => {
      const prev = i > 0 ? stops[i - 1] : null;
      const ok = Boolean(prev && located(prev) && located(s));
      const road = isRoadMode(s.mode_from_prev);
      return {
        queryKey: ["osrm", prev?.lat, prev?.lng, s.lat, s.lng],
        queryFn: () => osrm(prev!, s),
        enabled: ok && road,
        staleTime: Infinity,
        gcTime: Infinity,
        retry: 0,
      };
    }),
  });

  return stops.map((s, i) => {
    const prev = i > 0 ? stops[i - 1] : null;
    if (!prev || !located(prev) || !located(s)) return null;
    const from = { lat: prev.lat!, lng: prev.lng! };
    const to = { lat: s.lat!, lng: s.lng! };
    const q = results[i];
    if (isRoadMode(s.mode_from_prev) && q.data) {
      return applyModeFactor(q.data.distance, q.data.duration, s.mode_from_prev);
    }
    return estimateLegOffline(from, to, s.mode_from_prev);
  });
}

export function totalDistanceKm(legs: (LegEstimate | null)[]): number | null {
  const known = legs.filter((l): l is LegEstimate => l !== null);
  if (known.length === 0) return null;
  return known.reduce((s, l) => s + l.distanceKm, 0);
}
