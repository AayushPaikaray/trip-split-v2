// Shared domain types. These mirror the database rows (snake_case) one to one,
// so the same objects flow from Supabase through the money core to the UI.

export type TripStatus = "active" | "closed";
export type MemberRole = "admin" | "member";
export type TravelMode = "car" | "bus" | "train" | "flight" | "bike" | "walk";
export type ExpenseCat =
  | "stay"
  | "food"
  | "transport"
  | "activities"
  | "shopping"
  | "other";
export type SplitType = "equal" | "exact";

export const TRAVEL_MODES: TravelMode[] = [
  "car",
  "bus",
  "train",
  "flight",
  "bike",
  "walk",
];
export const EXPENSE_CATS: ExpenseCat[] = [
  "stay",
  "food",
  "transport",
  "activities",
  "shopping",
  "other",
];

/** ISO calendar date, e.g. "2026-12-04". */
export type ISODate = string;
/** ISO timestamp with offset. */
export type ISODateTime = string;

export interface Trip {
  id: string;
  name: string;
  origin: string;
  destination: string;
  start_date: ISODate;
  end_date: ISODate;
  base_currency: string;
  budget_per_person_minor: number | null;
  timezone: string;
  join_code: string;
  status: TripStatus;
  closed_at: ISODateTime | null;
  closed_by: string | null;
  is_demo: boolean;
  version: number;
  created_by: string;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface Member {
  id: string;
  trip_id: string;
  user_id: string | null;
  seq: number;
  display_name: string;
  role: MemberRole;
  joined_at: ISODateTime;
  active_from: ISODate;
  active_until: ISODate | null;
  left_at: ISODateTime | null;
  upi_id: string | null;
  color: string;
}

export interface StopSuggestions {
  places: { name: string; why: string }[];
  food: { name: string; what: string }[];
  tips: string[];
}

export interface Stop {
  id: string;
  trip_id: string;
  name: string;
  lat: number | null;
  lng: number | null;
  position: number;
  mode_from_prev: TravelMode;
  arrive_at: ISODateTime | null;
  depart_at: ISODateTime | null;
  stay_minutes: number | null;
  notes: string | null;
  ai_suggestions: StopSuggestions | null;
  ai_for_name: string | null;
  version: number;
  created_by: string | null;
  updated_at: ISODateTime;
}

export interface Expense {
  id: string;
  trip_id: string;
  title: string;
  amount_minor: number;
  category: ExpenseCat;
  expense_date: ISODate;
  paid_by: string; // member id
  split: SplitType;
  is_fixed_cost: boolean;
  stop_id: string | null;
  notes: string | null;
  version: number;
  created_by: string; // member id
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface ExpenseShare {
  expense_id: string;
  trip_id: string;
  member_id: string;
  share_minor: number;
  is_override: boolean;
}

export interface SettlementPayment {
  id: string;
  trip_id: string;
  from_member: string;
  to_member: string;
  amount_minor: number;
  created_by: string;
  paid_at: ISODateTime;
}

export interface ActivityEntry {
  id: number;
  trip_id: string;
  member_id: string | null;
  kind: string;
  summary: string;
  created_at: ISODateTime;
}

export interface TripPreview {
  trip_id: string;
  name: string;
  start_date: ISODate;
  end_date: ISODate;
  status: TripStatus;
  member_count: number;
  already_member: boolean;
  placeholders: { id: string; display_name: string }[];
}

/** Money-core outputs. */
export interface MemberBalance {
  memberId: string;
  paid: number;
  consumed: number;
  sent: number;
  received: number;
  net: number; // paid − consumed + sent − received; positive = is owed
}

export interface Transfer {
  from: string; // member id
  to: string; // member id
  amount: number; // minor units
}
