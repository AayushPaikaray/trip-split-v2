// Deterministic sample data: the PDF brief's sample scenario and the demo
// trip of SPEC 11.4. Used by unit tests and usable as a local preview dataset.
import type {
  Expense,
  ExpenseCat,
  ExpenseShare,
  ISODate,
  Member,
  SettlementPayment,
  Stop,
  TravelMode,
  Trip,
} from "@/lib/types";
import { addDays } from "@/lib/trip/dates";
import { splitEqual } from "./split";

export interface TripFixture {
  trip: Trip;
  members: Member[];
  stops: Stop[];
  expenses: Expense[];
  shares: ExpenseShare[];
  payments: SettlementPayment[];
}

export const FIXTURE_TZ = "Asia/Kolkata";
export const FIXTURE_IDS = {
  trip: "trip-rajasthan",
  aman: "m-aman",
  riya: "m-riya",
  karan: "m-karan",
  neha: "m-neha",
  delhi: "s-delhi",
  jaipur: "s-jaipur",
  ajmer: "s-ajmer",
  pushkar: "s-pushkar",
  udaipur: "s-udaipur",
} as const;

const COLORS = ["#6366f1", "#ec4899", "#f59e0b", "#10b981"];

function at(date: ISODate, time: string): string {
  return `${date}T${time}:00+05:30`;
}

function buildBase(day1: ISODate, name: string, isDemo: boolean) {
  const day = (n: number) => addDays(day1, n - 1);
  const created = at(day1, "08:00");
  const I = FIXTURE_IDS;

  const trip: Trip = {
    id: I.trip,
    name,
    origin: "Delhi",
    destination: "Udaipur",
    start_date: day(1),
    end_date: day(6),
    base_currency: "INR",
    budget_per_person_minor: isDemo ? 800000 : null,
    timezone: FIXTURE_TZ,
    join_code: "DEMO42",
    status: "active",
    closed_at: null,
    closed_by: null,
    is_demo: isDemo,
    version: 1,
    created_by: "user-aman",
    created_at: created,
    updated_at: created,
  };

  const member = (id: string, seq: number, display_name: string, fromDay: number): Member => ({
    id,
    trip_id: I.trip,
    user_id: seq === 1 ? "user-aman" : null,
    seq,
    display_name,
    role: seq === 1 ? "admin" : "member",
    joined_at: at(day(fromDay), "08:00"),
    active_from: day(fromDay),
    active_until: null,
    left_at: null,
    upi_id: null,
    color: COLORS[seq - 1],
  });
  const members: Member[] = [
    member(I.aman, 1, "Aman", 1),
    member(I.riya, 2, "Riya", 1),
    member(I.karan, 3, "Karan", 1),
    member(I.neha, 4, "Neha", 4),
  ];

  const stop = (
    id: string,
    position: number,
    stopName: string,
    lat: number,
    lng: number,
    mode: TravelMode,
    arrive: [number, string],
    depart: [number, string],
  ): Stop => ({
    id,
    trip_id: I.trip,
    name: stopName,
    lat,
    lng,
    position,
    mode_from_prev: mode,
    arrive_at: at(day(arrive[0]), arrive[1]),
    depart_at: at(day(depart[0]), depart[1]),
    stay_minutes: null,
    notes: null,
    ai_suggestions: null,
    ai_for_name: null,
    version: 1,
    created_by: I.aman,
    updated_at: created,
  });
  const stops: Stop[] = [
    stop(I.delhi, 1, "Delhi", 28.6139, 77.209, "car", [1, "05:00"], [1, "06:00"]),
    stop(I.jaipur, 2, "Jaipur", 26.9124, 75.7873, "train", [1, "11:00"], [3, "16:00"]),
    stop(I.ajmer, 3, "Ajmer", 26.4499, 74.6399, "car", [3, "18:30"], [4, "10:00"]),
    stop(I.pushkar, 4, "Pushkar", 26.4897, 74.5511, "car", [4, "11:00"], [5, "15:00"]),
    stop(I.udaipur, 5, "Udaipur", 24.5854, 73.7125, "bus", [5, "21:00"], [6, "18:00"]),
  ];

  const expenses: Expense[] = [];
  const shares: ExpenseShare[] = [];
  const bySeq = new Map(members.map((m) => [m.id, m]));

  const add = (
    n: number,
    dayN: number,
    title: string,
    category: ExpenseCat,
    amount_minor: number,
    paid_by: string,
    stop_id: string,
    split: { equal: string[] } | { exact: [string, number][] },
    is_fixed_cost = false,
  ) => {
    const id = `e-${n}`;
    const ts = at(day(dayN), `12:${String(n).padStart(2, "0")}`);
    expenses.push({
      id,
      trip_id: I.trip,
      title,
      amount_minor,
      category,
      expense_date: day(dayN),
      paid_by,
      split: "equal" in split ? "equal" : "exact",
      is_fixed_cost,
      stop_id,
      notes: null,
      version: 1,
      created_by: paid_by,
      created_at: ts,
      updated_at: ts,
    });
    const rows =
      "equal" in split
        ? splitEqual(
            amount_minor,
            split.equal.map((mid) => ({ id: mid, seq: bySeq.get(mid)!.seq })),
          )
        : split.exact.map(([member_id, share_minor]) => ({ member_id, share_minor }));
    for (const r of rows) {
      shares.push({ expense_id: id, trip_id: I.trip, is_override: false, ...r });
    }
  };

  return { fixture: { trip, members, stops, expenses, shares, payments: [] } as TripFixture, add };
}

/**
 * The PDF brief's sample scenario: hotel 9,000 (Aman; A, R, K), dinner 2,400
 * (Riya; A, R, K), scooter 1,200 (Karan; all four).
 * Nets: Aman +4,900, Riya −1,700, Karan −2,900, Neha −300.
 */
export function buildPdfSampleFixture(day1: ISODate): TripFixture {
  const I = FIXTURE_IDS;
  const { fixture, add } = buildBase(day1, "Rajasthan Trip", false);
  const ark = [I.aman, I.riya, I.karan];
  add(1, 1, "Jaipur hotel", "stay", 900000, I.aman, I.jaipur, { equal: ark }, true);
  add(2, 2, "Dinner in Jaipur", "food", 240000, I.riya, I.jaipur, { equal: ark });
  add(3, 4, "Scooter rental", "transport", 120000, I.karan, I.ajmer, {
    equal: [...ark, I.neha],
  });
  return fixture;
}

/** The demo trip of SPEC 11.4 (eight expenses, budget 8,000 per person). */
export function buildDemoFixture(day1: ISODate): TripFixture {
  const I = FIXTURE_IDS;
  const { fixture, add } = buildBase(day1, "Rajasthan Trip (demo)", true);
  const ark = [I.aman, I.riya, I.karan];
  const all = [...ark, I.neha];
  add(1, 1, "Jaipur hotel", "stay", 900000, I.aman, I.jaipur, { equal: ark }, true);
  add(2, 1, "Train Delhi → Jaipur", "transport", 135000, I.karan, I.jaipur, { equal: ark });
  add(3, 2, "Dinner in Jaipur", "food", 240000, I.riya, I.jaipur, { equal: ark });
  add(4, 3, "Amber Fort tickets", "activities", 100000, I.aman, I.jaipur, { equal: ark });
  add(5, 4, "Scooter rental", "transport", 120000, I.karan, I.ajmer, { equal: all });
  add(6, 5, "Pushkar café", "food", 185000, I.neha, I.pushkar, {
    exact: [
      [I.aman, 50000],
      [I.riya, 45000],
      [I.karan, 40000],
      [I.neha, 50000],
    ],
  });
  add(7, 5, "Souvenirs", "shopping", 90000, I.riya, I.pushkar, { equal: [I.riya, I.neha] });
  add(8, 6, "Udaipur boat ride", "activities", 160000, I.aman, I.udaipur, { equal: all });
  return fixture;
}
