import type { TravelMode } from "@/lib/types";
import { haversineKm, type LatLng } from "./haversine";

export interface LegEstimate {
  distanceKm: number;
  durationMin: number;
  /** true when derived from straight-line distance rather than a road router. */
  approx: boolean;
}

/** Modes whose estimate comes from OSRM when it is reachable. */
export const ROAD_MODES: TravelMode[] = ["car", "bus", "bike"];

const ROAD_DURATION_FACTOR: Record<TravelMode, number> = {
  car: 1,
  bus: 1.3,
  bike: 1.15,
  train: 1,
  flight: 1,
  walk: 1,
};

export function isRoadMode(mode: TravelMode): boolean {
  return ROAD_MODES.includes(mode);
}

/**
 * Estimate from coordinates alone (spec 11.1): the defined formula for
 * train / flight / walk, and the OSRM-failure fallback (haversine × 1.3 at
 * 45 km/h, then the mode's duration factor) for car / bus / bike.
 */
export function estimateLegOffline(
  from: LatLng,
  to: LatLng,
  mode: TravelMode,
): { distanceKm: number; durationMin: number; approx: true } {
  const hav = haversineKm(from, to);
  let distanceKm: number;
  let durationMin: number;
  switch (mode) {
    case "train":
      distanceKm = hav * 1.2;
      durationMin = (distanceKm / 60) * 60;
      break;
    case "flight":
      distanceKm = hav;
      durationMin = (distanceKm / 700) * 60 + 90;
      break;
    case "walk":
      distanceKm = hav * 1.3;
      durationMin = (distanceKm / 5) * 60;
      break;
    default:
      distanceKm = hav * 1.3;
      durationMin = (distanceKm / 45) * 60 * ROAD_DURATION_FACTOR[mode];
  }
  return { distanceKm, durationMin, approx: true };
}

/** Turn an OSRM driving result into an estimate for a road mode. */
export function applyModeFactor(
  osrmDistanceM: number,
  osrmDurationS: number,
  mode: TravelMode,
): LegEstimate {
  return {
    distanceKm: osrmDistanceM / 1000,
    durationMin: (osrmDurationS / 60) * ROAD_DURATION_FACTOR[mode],
    approx: false,
  };
}

/** "850 m", "8.4 km", "281 km" */
export function formatDistance(km: number): string {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  if (km < 10) return `${(Math.round(km * 10) / 10).toFixed(1).replace(/\.0$/, "")} km`;
  return `${Math.round(km).toLocaleString("en-IN")} km`;
}

/** "45 m", "4 h", "4 h 30 m" */
export function formatDuration(min: number): string {
  const total = Math.max(0, Math.round(min));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} m`;
  return m === 0 ? `${h} h` : `${h} h ${m} m`;
}
