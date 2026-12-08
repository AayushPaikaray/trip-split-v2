// Thin, typed wrappers over Supabase. Every function throws an AppError.
import { supabase } from "./supabase";
import { toAppError } from "./errors";
import type {
  ActivityEntry,
  Expense,
  ExpenseCat,
  ExpenseShare,
  Member,
  MemberRole,
  SettlementPayment,
  SplitType,
  Stop,
  StopSuggestions,
  TravelMode,
  Trip,
  TripPreview,
  TripStatus,
} from "./types";

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase().rpc(fn, args);
  if (error) throw toAppError(error);
  return data as T;
}

function num(v: unknown): number {
  return typeof v === "string" ? Number(v) : (v as number);
}

export interface TripBundle {
  trip: Trip;
  members: Member[];
  stops: Stop[];
  expenses: Expense[];
  shares: ExpenseShare[];
  payments: SettlementPayment[];
}

/** Loads everything for a trip in parallel. Returns null when the user is not a member. */
export async function fetchTripBundle(tripId: string): Promise<TripBundle | null> {
  const sb = supabase();
  const [trip, members, stops, expenses, shares, payments] = await Promise.all([
    sb.from("trips").select("*").eq("id", tripId).maybeSingle(),
    sb.from("members").select("*").eq("trip_id", tripId).order("seq"),
    sb.from("stops").select("*").eq("trip_id", tripId).order("position"),
    sb
      .from("expenses")
      .select("*")
      .eq("trip_id", tripId)
      .order("expense_date", { ascending: false })
      .order("created_at", { ascending: false }),
    sb.from("expense_shares").select("*").eq("trip_id", tripId),
    sb
      .from("settlement_payments")
      .select("*")
      .eq("trip_id", tripId)
      .order("paid_at", { ascending: false }),
  ]);
  for (const r of [trip, members, stops, expenses, shares, payments]) {
    if (r.error) throw toAppError(r.error);
  }
  if (!trip.data) return null;
  const t = trip.data as Trip;
  return {
    trip: {
      ...t,
      budget_per_person_minor:
        t.budget_per_person_minor == null ? null : num(t.budget_per_person_minor),
    },
    members: (members.data ?? []) as Member[],
    stops: (stops.data ?? []) as Stop[],
    expenses: ((expenses.data ?? []) as Expense[]).map((e) => ({
      ...e,
      amount_minor: num(e.amount_minor),
    })),
    shares: ((shares.data ?? []) as ExpenseShare[]).map((s) => ({
      ...s,
      share_minor: num(s.share_minor),
    })),
    payments: ((payments.data ?? []) as SettlementPayment[]).map((p) => ({
      ...p,
      amount_minor: num(p.amount_minor),
    })),
  };
}

export async function fetchActivity(tripId: string): Promise<ActivityEntry[]> {
  const { data, error } = await supabase()
    .from("activity_log")
    .select("*")
    .eq("trip_id", tripId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw toAppError(error);
  return (data ?? []) as ActivityEntry[];
}

export interface MyTrip {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  status: TripStatus;
  is_demo: boolean;
  member_count: number;
  my_role: MemberRole;
}
export const myTrips = () => rpc<MyTrip[]>("my_trips");

// ---- trips & members -------------------------------------------------------

export interface Geo {
  lat: number;
  lng: number;
}

export const createTrip = (a: {
  name: string;
  origin: string;
  destination: string;
  start: string;
  end: string;
  currency: string;
  timezone: string;
  displayName: string;
  originGeo: Geo | null;
  destGeo: Geo | null;
  budgetMinor: number | null;
}) =>
  rpc<string>("create_trip", {
    p_name: a.name,
    p_origin: a.origin,
    p_destination: a.destination,
    p_start: a.start,
    p_end: a.end,
    p_currency: a.currency,
    p_timezone: a.timezone,
    p_display_name: a.displayName,
    p_origin_geo: a.originGeo,
    p_dest_geo: a.destGeo,
    p_budget_minor: a.budgetMinor,
  });

export const createDemoTrip = (displayName = "Aman") =>
  rpc<string>("create_demo_trip", { p_display_name: displayName });

export const getTripPreview = (code: string) =>
  rpc<TripPreview>("get_trip_preview", { p_code: code });

export const joinTrip = (code: string, displayName: string, claim: string | null) =>
  rpc<string>("join_trip", {
    p_code: code,
    p_display_name: displayName,
    p_claim_member: claim,
  });

export const addPlaceholderMember = (
  tripId: string,
  displayName: string,
  activeFrom: string | null,
) =>
  rpc<string>("add_placeholder_member", {
    p_trip: tripId,
    p_display_name: displayName,
    p_active_from: activeFrom,
  });

export interface AffectedResult {
  affected_expense_ids: string[];
}

export type MemberFields = Partial<{
  display_name: string;
  role: MemberRole;
  active_from: string;
  active_until: string | null;
  upi_id: string | null;
}>;

export const updateMember = (memberId: string, fields: MemberFields) =>
  rpc<AffectedResult>("update_member", { p_member: memberId, p_fields: fields });

export const markLeft = (memberId: string, lastDay: string | null) =>
  rpc<AffectedResult>("mark_left", { p_member: memberId, p_last_day: lastDay });

export const markRejoined = (memberId: string) =>
  rpc<AffectedResult>("mark_rejoined", { p_member: memberId });

export const removeMember = (memberId: string) =>
  rpc<void>("remove_member", { p_member: memberId });

export type TripFields = Partial<{
  name: string;
  start_date: string;
  end_date: string;
  budget_per_person_minor: number | null;
  base_currency: string;
}>;

export const updateTrip = (tripId: string, fields: TripFields, version: number) =>
  rpc<Trip>("update_trip", {
    p_trip: tripId,
    p_fields: fields,
    p_expected_version: version,
  });

export const closeTrip = (tripId: string) => rpc<Trip>("close_trip", { p_trip: tripId });
export const reopenTrip = (tripId: string) => rpc<Trip>("reopen_trip", { p_trip: tripId });

// ---- stops -------------------------------------------------------------------

export type StopFields = Partial<{
  name: string;
  lat: number | null;
  lng: number | null;
  mode_from_prev: TravelMode;
  arrive_at: string | null;
  depart_at: string | null;
  stay_minutes: number | null;
  notes: string | null;
  ai_suggestions: StopSuggestions | null;
  ai_for_name: string | null;
}>;

export const addStop = (tripId: string, afterStop: string | null, fields: StopFields) =>
  rpc<Stop>("add_stop", { p_trip: tripId, p_after_stop: afterStop, p_fields: fields });

export const addStopsBulk = (tripId: string, afterStop: string | null, stops: StopFields[]) =>
  rpc<Stop[]>("add_stops_bulk", {
    p_trip: tripId,
    p_after_stop: afterStop,
    p_stops: stops,
  });

export const moveStop = (stopId: string, afterStop: string | null) =>
  rpc<Stop>("move_stop", { p_stop: stopId, p_after_stop: afterStop });

export const deleteStop = (stopId: string) => rpc<void>("delete_stop", { p_stop: stopId });

/**
 * Optimistic-version update. Returns the fresh row, or null when the row was
 * changed (or deleted) by someone else since `version` was read.
 * Pass version = null for last-write-wins fields (mode chip, AI cache).
 */
export async function updateStop(
  stopId: string,
  fields: StopFields,
  version: number | null,
): Promise<Stop | null> {
  let q = supabase().from("stops").update(fields).eq("id", stopId);
  if (version != null) q = q.eq("version", version);
  const { data, error } = await q.select();
  if (error) throw toAppError(error);
  return ((data ?? [])[0] as Stop | undefined) ?? null;
}

// ---- expenses & payments -------------------------------------------------------

export interface ExpenseInput {
  id?: string;
  title: string;
  amount_minor: number;
  category: ExpenseCat;
  expense_date: string;
  paid_by: string;
  split: SplitType;
  is_fixed_cost: boolean;
  stop_id: string | null;
  notes: string | null;
}

export const saveExpense = (
  tripId: string,
  expense: ExpenseInput,
  shares: { member_id: string; share_minor: number }[],
  expectedVersion: number | null,
) =>
  rpc<Expense>("save_expense", {
    p_trip: tripId,
    p_expense: expense,
    p_shares: shares,
    p_expected_version: expectedVersion,
  });

export const deleteExpense = (expenseId: string, expectedVersion: number | null) =>
  rpc<void>("delete_expense", {
    p_expense: expenseId,
    p_expected_version: expectedVersion,
  });

export const recordPayment = (tripId: string, from: string, to: string, amountMinor: number) =>
  rpc<SettlementPayment>("record_payment", {
    p_trip: tripId,
    p_from: from,
    p_to: to,
    p_amount_minor: amountMinor,
  });

export const deletePayment = (paymentId: string) =>
  rpc<void>("delete_payment", { p_payment: paymentId });
