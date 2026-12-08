import { describe, expect, it } from "vitest";
import { toMinor } from "@/lib/currency";
import { defaultParticipants } from "@/lib/money/eligibility";
import { buildDemoFixture, FIXTURE_IDS as I } from "@/lib/money/fixtures";
import { mkMember } from "@/lib/money/testutil";
import type { Stop } from "@/lib/types";
import {
  addDays,
  dayNumber,
  daysBetweenInclusive,
  formatDayLabel,
  localDateOf,
  todayInTz,
} from "./dates";
import { matchMember } from "./matchMember";
import { parseExpenseLocal } from "./parseExpenseLocal";
import { parsedExpenseSchema } from "./parsedExpense";
import { stopForDate } from "./stopForDate";

const TZ = "Asia/Kolkata";

describe("dates", () => {
  it("basic helpers", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(dayNumber("2026-12-01", "2026-12-04")).toBe(4);
    expect(daysBetweenInclusive("2026-12-01", "2026-12-06")).toBe(6);
    expect(daysBetweenInclusive("2026-12-06", "2026-12-01")).toBe(0);
    expect(formatDayLabel("2026-12-04")).toBe("Fri 4 Dec");
  });
  it("local dates respect the timezone", () => {
    expect(localDateOf("2026-12-03T20:00:00Z", TZ)).toBe("2026-12-04");
    expect(localDateOf("2026-12-03T20:00:00Z", "America/New_York")).toBe("2026-12-03");
    expect(todayInTz(TZ, new Date("2026-12-07T19:00:00Z"))).toBe("2026-12-08");
  });
});

describe("stopForDate", () => {
  const s = (id: string, position: number, arrive: string | null, depart: string | null) =>
    ({ id, position, arrive_at: arrive, depart_at: depart }) as Stop;
  const t = (d: string, time = "12:00") => `${d}T${time}:00+05:30`;
  const stops = [
    s("c", 3, t("2026-12-06"), t("2026-12-08")),
    s("a", 1, t("2026-12-01"), t("2026-12-03")),
    s("b", 2, t("2026-12-03"), t("2026-12-04")),
  ];
  it("date inside a stay", () => {
    expect(stopForDate(stops, "2026-12-02", TZ)).toBe("a");
    expect(stopForDate(stops, "2026-12-07", TZ)).toBe("c");
  });
  it("travel day between stops → last stop already reached", () => {
    expect(stopForDate(stops, "2026-12-05", TZ)).toBe("b");
    expect(stopForDate(stops, "2026-12-20", TZ)).toBe("c");
  });
  it("before the first arrival → null", () => {
    expect(stopForDate(stops, "2026-11-30", TZ)).toBeNull();
  });
  it("no dated stops → null", () => {
    expect(stopForDate([s("a", 1, null, null), s("b", 2, null, t("2026-12-02"))], "2026-12-02", TZ)).toBeNull();
    expect(stopForDate([], "2026-12-02", TZ)).toBeNull();
  });
  it("overlapping stays → later in route order wins", () => {
    expect(stopForDate(stops, "2026-12-03", TZ)).toBe("b");
  });
  it("open-ended stay (no departure)", () => {
    expect(stopForDate([s("a", 1, t("2026-12-01"), null)], "2026-12-09", TZ)).toBe("a");
  });
  it("uses the trip timezone for timestamps", () => {
    // 20:00 UTC on the 3rd is already the 4th in India.
    const late = [s("a", 1, "2026-12-03T20:00:00Z", null)];
    expect(stopForDate(late, "2026-12-03", TZ)).toBeNull();
    expect(stopForDate(late, "2026-12-03", "UTC")).toBe("a");
  });
  it("demo route: Day 2 is Jaipur, Day 6 is Udaipur", () => {
    const f = buildDemoFixture("2026-12-01");
    expect(stopForDate(f.stops, "2026-12-02", TZ)).toBe(I.jaipur);
    expect(stopForDate(f.stops, "2026-12-06", TZ)).toBe(I.udaipur);
  });
});

const members = [
  mkMember("m1", 1, "2026-12-01", null, "Aman"),
  mkMember("m2", 2, "2026-12-01", null, "Riya"),
  mkMember("m3", 3, "2026-12-01", null, "Karan"),
  mkMember("m4", 4, "2026-12-04", null, "Neha"),
  mkMember("m5", 5, "2026-12-01", null, "Kavya"),
];

describe("matchMember", () => {
  it("exact, case-insensitive", () => {
    expect(matchMember("riya", members)?.id).toBe("m2");
    expect(matchMember("  KARAN ", members)?.id).toBe("m3");
  });
  it("unique prefix; ambiguous prefix left unset", () => {
    expect(matchMember("Ne", members)?.id).toBe("m4");
    expect(matchMember("Ka", members)).toBeNull();
    expect(matchMember("Kar", members)?.id).toBe("m3");
  });
  it("unique Levenshtein distance ≤ 1", () => {
    expect(matchMember("Rhiya", members)?.id).toBe("m2");
    expect(matchMember("Amam", members)?.id).toBe("m1");
    expect(matchMember("Kavan", members)?.id).toBe("m3"); // Karan is 1 away, Kavya 2
    const close = [mkMember("a", 1, "2026-12-01", null, "Mira"), mkMember("b", 2, "2026-12-01", null, "Mina")];
    expect(matchMember("Mita", close)).toBeNull(); // both 1 away → ambiguous
    expect(matchMember("Karthik", members)).toBeNull(); // too far
  });
  it("me / I → current member", () => {
    expect(matchMember("me", members, "m3")?.id).toBe("m3");
    expect(matchMember("I", members, "m1")?.id).toBe("m1");
    expect(matchMember("me", members)).toBeNull();
  });
  it("unknown name left unset", () => {
    expect(matchMember("Zoya", members)).toBeNull();
    expect(matchMember("", members)).toBeNull();
  });
  it("duplicate display names are ambiguous", () => {
    const dup = [...members, mkMember("m6", 6, "2026-12-01", null, "riya")];
    expect(matchMember("Riya", dup)).toBeNull();
  });
});

describe("parseExpenseLocal", () => {
  const opts = { today: "2026-12-05", tripStart: "2026-12-01" };
  it("Riya paid 2400 for dinner split with everyone", () => {
    expect(parseExpenseLocal("Riya paid 2400 for dinner split with everyone", opts)).toEqual({
      title: "dinner", amount: "2400", category: "food", date: null,
      paid_by: "Riya", participants: "all", split: "equal", exact: null,
    });
  });
  it("I paid 1200 scooter rental yesterday", () => {
    expect(parseExpenseLocal("I paid 1200 scooter rental yesterday", opts)).toEqual({
      title: "scooter rental", amount: "1200", category: "transport", date: "2026-12-04",
      paid_by: "me", participants: null, split: null, exact: null,
    });
  });
  it("Karan paid 900 for tickets between Karan and Neha", () => {
    expect(parseExpenseLocal("Karan paid 900 for tickets between Karan and Neha", opts)).toEqual({
      title: "tickets", amount: "900", category: "activities", date: null,
      paid_by: "Karan", participants: ["Karan", "Neha"], split: "equal", exact: null,
    });
  });
  it("cab 350", () => {
    expect(parseExpenseLocal("cab 350", opts)).toEqual({
      title: "cab", amount: "350", category: "transport", date: null,
      paid_by: null, participants: null, split: null, exact: null,
    });
  });
  it("other shapes", () => {
    const a = parseExpenseLocal("Aman paid ₹1,234.50 for hotel today, split with Riya, Karan and me.", opts);
    expect(a).toMatchObject({
      title: "hotel", amount: "1,234.50", category: "stay", date: "2026-12-05",
      paid_by: "Aman", participants: ["Aman", "Riya", "Karan", "me"],
    });
    expect(toMinor(a.amount!, "INR")).toBe(123450);
    expect(parseExpenseLocal("350 for chai", opts)).toMatchObject({ title: "chai", amount: "350", category: "food" });
    expect(parseExpenseLocal("dinners 500", opts)).toMatchObject({ title: "dinners", amount: "500" });
    expect(parseExpenseLocal("Neha paid 600 for entry on day 2", opts)).toMatchObject({
      title: "entry", amount: "600", date: "2026-12-02", category: "activities",
    });
    expect(parseExpenseLocal("random words", opts)).toMatchObject({ title: "random words", amount: null, category: null });
    expect(parseExpenseLocal("Riya paid 900 for lunch split with everyone except Karan", opts).participants).toBeNull();
  });
  it("every result satisfies the shared zod schema", () => {
    for (const text of ["cab 350", "Riya paid 2400 for dinner split with everyone", "", "???"]) {
      expect(parsedExpenseSchema.safeParse(parseExpenseLocal(text, opts)).success).toBe(true);
    }
  });
  it("names resolve through matchMember; unknown payer left unset", () => {
    const p = parseExpenseLocal("Karan paid 900 for tickets between Karan and Neha", opts);
    expect(matchMember(p.paid_by!, members)?.id).toBe("m3");
    expect((p.participants as string[]).map((n) => matchMember(n, members)?.id)).toEqual(["m3", "m4"]);
    const q = parseExpenseLocal("Zoya paid 100 for chai", opts);
    expect(q.paid_by).toBe("Zoya");
    expect(matchMember(q.paid_by!, members)).toBeNull();
    const me = parseExpenseLocal("I paid 1200 scooter rental yesterday", opts);
    expect(matchMember(me.paid_by!, members, "m2")?.id).toBe("m2");
  });
  it('"everyone" respects eligibility on the parsed date', () => {
    // Neha (m4) is active from 4 Dec. "yesterday" from the 4th is the 3rd.
    const p = parseExpenseLocal("Riya paid 2400 for dinner yesterday split with everyone", { today: "2026-12-04" });
    expect(p.participants).toBe("all");
    expect(p.date).toBe("2026-12-03");
    expect(defaultParticipants(members, p.date!).map((m) => m.id)).toEqual(["m1", "m2", "m3", "m5"]);
    const today = parseExpenseLocal("Riya paid 2400 for dinner today split with everyone", { today: "2026-12-04" });
    expect(defaultParticipants(members, today.date!).map((m) => m.id)).toEqual(["m1", "m2", "m3", "m4", "m5"]);
  });
});
