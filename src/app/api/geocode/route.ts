import { NextResponse } from "next/server";

export interface Place {
  name: string;
  label: string;
  lat: number;
  lng: number;
}

const cache = new Map<string, { at: number; places: Place[] }>();
const TTL = 24 * 60 * 60 * 1000;

async function fetchJson(url: string, ms: number): Promise<unknown> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { "User-Agent": "TripSplit/1.0 (trip planner web app)", Accept: "application/json" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    name?: string;
    city?: string;
    county?: string;
    state?: string;
    country?: string;
  };
}

async function photon(q: string): Promise<Place[]> {
  const url = `https://photon.komoot.io/api/?limit=6&lang=en&q=${encodeURIComponent(q)}`;
  const json = (await fetchJson(url, 4000)) as { features?: PhotonFeature[] };
  const out: Place[] = [];
  for (const f of json.features ?? []) {
    const c = f.geometry?.coordinates;
    const p = f.properties ?? {};
    const name = p.name ?? p.city;
    if (!c || !name) continue;
    const parts = [p.city !== name ? p.city : null, p.state, p.country].filter(Boolean);
    out.push({ name, label: parts.join(", "), lat: c[1], lng: c[0] });
  }
  return out;
}

interface NominatimRow {
  lat: string;
  lon: string;
  name?: string;
  display_name: string;
}

async function nominatim(q: string): Promise<Place[]> {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&accept-language=en&q=${encodeURIComponent(q)}`;
  const rows = (await fetchJson(url, 5000)) as NominatimRow[];
  return rows.map((r) => {
    const [first, ...rest] = r.display_name.split(", ");
    return {
      name: r.name || first,
      label: rest.slice(-3).join(", "),
      lat: Number(r.lat),
      lng: Number(r.lon),
    };
  });
}

function dedupe(places: Place[]): Place[] {
  const seen = new Set<string>();
  return places.filter((p) => {
    const k = `${p.name}|${p.label}`.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export async function GET(request: Request) {
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 120);
  if (q.length < 2) return NextResponse.json({ places: [] });

  const key = q.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) {
    return NextResponse.json({ places: hit.places });
  }

  let places: Place[] = [];
  try {
    places = await photon(q);
  } catch {
    places = [];
  }
  if (places.length === 0) {
    try {
      places = await nominatim(q);
    } catch {
      return NextResponse.json({ places: [], error: "unavailable" });
    }
  }
  places = dedupe(places).slice(0, 5);
  if (cache.size > 500) cache.clear();
  cache.set(key, { at: Date.now(), places });
  return NextResponse.json(
    { places },
    { headers: { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800" } },
  );
}
