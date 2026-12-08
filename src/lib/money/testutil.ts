// Test helpers (no production use).
import type { Member } from "@/lib/types";

/** Small seeded PRNG (mulberry32) for property tests. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randInt(rnd: () => number, min: number, max: number): number {
  return min + Math.floor(rnd() * (max - min + 1));
}

export function shuffle<T>(rnd: () => number, list: T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function mkMember(
  id: string,
  seq: number,
  active_from = "2026-12-01",
  active_until: string | null = null,
  display_name = id,
): Member {
  return {
    id,
    trip_id: "t",
    user_id: null,
    seq,
    display_name,
    role: seq === 1 ? "admin" : "member",
    joined_at: `${active_from}T08:00:00+05:30`,
    active_from,
    active_until,
    left_at: null,
    upi_id: null,
    color: "#000000",
  };
}
