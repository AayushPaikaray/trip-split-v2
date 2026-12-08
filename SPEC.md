# TripSplit — Product & Technical Specification

> On approval, step 1 is to save this document verbatim as `SPEC.md` in the project root and build from it.

## 0. Context

`TripSplit_PromptWarsPS_GDG.pdf` is the GDG IIT Patna × Hack2Skill solo hackathon brief: build and deploy a collaborative group trip planner with multi-stop routes, members who join or leave mid-trip, shared expenses and a minimised settlement.

- **Deadline:** 8 Dec 2026, 18:00 IST.
- **Scoring:** Section 4 must-haves (base score) + Section 5 edge cases (evaluators run hidden tests on the live site) + extras that work on the deployed site and are listed in the README.
- **Hard rules:** money logic is deterministic code, never LLM output; no secrets in the repo (`.env.example` required); external API failures must not break the core app; public URL + public GitHub repo + README.

**Decisions already made**

| Topic | Decision |
|---|---|
| Stack | Next.js (App Router, TypeScript) + Supabase (Postgres, Auth, Realtime) + Vercel, all free tier |
| Auth | Guest name via Supabase anonymous sign-in; optional Google sign-in |
| Extras (round 1) | Route map + travel estimates, UPI settle-up + mark paid, Gemini suggestions, plus realtime sync, demo trip, activity log |
| Extras (round 2, standout set) | Guided demo tour, Magic add (text / voice → expense form), AI route draft, Trip Wrapped, spend on the map, weather per stop, installable PWA, per-person budget |
| Dev env | Node runs in a podman container; nothing installed on the host |

**Current state:** the directory holds only the PDF; it is not a git repo; Node is absent; `gh` is not logged in.

---

## 1. Glossary

| Term | Meaning |
|---|---|
| Trip | One shared plan with route, members, expenses. Status `active` or `closed`. |
| Member | A person's seat in one trip. May be linked to a user, or a *placeholder* (no user yet). |
| Admin / Member | Roles. Admin manages members and trip settings. |
| Active window | `[active_from, active_until]` dates (inclusive) in which a member is charged by default. |
| Eligible | Member M is eligible for an expense dated D when `M.active_from <= D` and (`M.active_until` is null or `D <= M.active_until`). |
| Override | A share given to an ineligible member, allowed only when saved by an Admin. |
| Minor units | Integer amount in the currency's smallest unit (paise for INR). All money is stored and computed this way. |
| Net balance | `paid − consumed + payments sent − payments received`. Positive = is owed. |
| Day N | `expense_date − trip.start_date + 1`. |

---

## 2. Requirement traceability

Every PDF item gets an ID used in section 14 (acceptance tests).

| ID | PDF ref | Requirement | Spec section |
|---|---|---|---|
| R-T1 | 4.1.1 | Create trip: name, origin, destination, dates, base currency | 7.1, 9.2 |
| R-T2 | 4.1.2 | Invite by shareable link or join code | 7.1, 9.3 |
| R-T3 | 4.1.3 | Join an ongoing trip at any time; join date/time recorded | 6.2, 7.1 |
| R-T4 | 4.1.4 | Mark left/inactive from a point; not charged later | 5.1, 7.1 |
| R-T5 | 4.1.5 | Roles Admin and Member | 6.4, 7 |
| R-T6 | 4.1.6 | Shared data across users; realtime as bonus | 8 |
| R-R1 | 4.2.1 | Origin, destination, any number of intermediate stops | 6.2, 9.5 |
| R-R2 | 4.2.2 | Add, remove, edit, reorder stops; insert mid-route | 7.2, 9.5 |
| R-R3 | 4.2.3 | Mode per leg: car/cab, bus, train, flight, bike, walking | 6.2, 9.5 |
| R-R4 | 4.2.4 | Stop: arrival/departure datetime, stay duration, notes | 6.2, 9.5 |
| R-R5 | 4.2.5 | Route shared and visible to all | 8 |
| R-E1 | 4.3.1 | Expense: title, amount, category, date, payer, participants | 6.2, 9.6 |
| R-E2 | 4.3.2 | Split types: equal among selected, exact per person | 5.2 |
| R-E3 | 4.3.3 | Late joiner / early leaver rule with Admin override | 5.1 |
| R-E4 | 4.3.4 | Fixed costs entered up front with payer list | 9.6 |
| R-E5 | 4.3.5 | Rounding: shares sum exactly to total | 5.2 |
| R-B1 | 4.4 | Live running net balance per person | 5.3, 9.7 |
| R-S1 | 4.5.1 | Total trip cost and per-person spend | 9.9 |
| R-S2 | 4.5.2 | Category breakdown chart | 9.9 |
| R-S3 | 4.5.3 | Day-wise spending trend | 9.9 |
| R-S4 | 4.5.4 | Paid vs consumed per person | 9.9 |
| R-S5 | 4.5.5 | Settlement plan with minimised transactions | 5.4 |
| R-F1..4 | 4.6 | Design system, responsive, loading/empty/error states, quick entry | 10 |
| R-D1 | 4.7 | Live public URL, GitHub linked | 12 |
| R-X1..9 | 5 | The nine edge-case rows | 14.2 |

---

## 3. Tech stack

| Layer | Choice | Notes |
|---|---|---|
| Framework | Next.js, latest stable, App Router, TypeScript strict | Trip pages are client components |
| Styling | Tailwind CSS + shadcn/ui (Radix) + lucide-react icons | Design tokens in section 10 |
| Data fetching | TanStack Query v5 | Cache keyed per trip, invalidated by realtime |
| Backend | Supabase: Postgres + RLS + RPC functions, Auth, Realtime | `@supabase/supabase-js` only; session in localStorage, no SSR cookies |
| Validation | zod | Forms and API route payloads |
| Charts | Recharts | |
| Map | react-leaflet + OpenStreetMap raster tiles | No key |
| Geocoding | Photon (`photon.komoot.io`) for autocomplete, Nominatim as fallback, both via `/api/geocode` | No key |
| Routing estimates | OSRM public demo server, haversine fallback | No key |
| LLM | Gemini API free tier via `/api/suggest` | Model id from `GEMINI_MODEL`; pick the current free Flash model from the docs at build time |
| Drag and drop | `@dnd-kit/core` + `@dnd-kit/sortable` | Touch friendly |
| QR | `qrcode.react` | Invite link and UPI |
| Guided tour | `driver.js` | Small, MIT, no React dependency |
| Share image | `html-to-image` | Trip Wrapped card → PNG |
| Weather | Open-Meteo forecast API, called from the browser | No key |
| Voice input | Web Speech API (`SpeechRecognition`) | Mic button hidden where unsupported |
| PWA | `app/manifest.ts` + a minimal hand-written service worker | No plugin |
| Tests | Vitest | Money core is 100% pure functions |
| Hosting | Vercel Hobby | Auto-deploy from GitHub `main` |

**Architecture rules**

1. The browser talks to Supabase directly. Reads are plain selects guarded by RLS.
2. Every write that touches more than one row, or needs a role check, goes through a Postgres RPC (`security definer`, `set search_path = public`).
3. All money maths lives in `src/lib/money/` as pure TypeScript. The database only *validates* (sums, membership, eligibility); it never computes shares or settlements. Single source of truth, fully unit tested.
4. Next.js server routes exist only for the Gemini calls (`/api/suggest`, `/api/parse-expense`, `/api/draft-route`) and `/api/geocode`. The three Gemini routes share `src/lib/server/gemini.ts`: bearer-token check, 10 s timeout, JSON-schema response, zod validation, one retry on invalid JSON, and a uniform `{error: 'unavailable' | 'rate_limited' | 'not_configured'}` failure shape.
5. **The LLM never decides money.** It may propose text fields and transcribe amounts the user stated; every value lands in an editable form the user must confirm, and shares, balances and settlements are always computed by `src/lib/money/`.

---

## 4. Project structure

```
.
├── SPEC.md
├── README.md
├── .env.example
├── .gitignore
├── scripts/
│   ├── n                  # podman wrapper: ./scripts/n npm run dev
│   └── db-push.sh         # applies supabase/migrations to the hosted DB
├── supabase/
│   └── migrations/
│       ├── 0001_schema.sql
│       ├── 0002_rls.sql
│       ├── 0003_rpc.sql
│       └── 0004_demo.sql
└── src/
    ├── app/
    │   ├── layout.tsx, globals.css, providers.tsx
    │   ├── page.tsx                      # landing
    │   ├── join/[code]/page.tsx
    │   ├── trip/[tripId]/layout.tsx      # shell, tabs, realtime subscription
    │   ├── trip/[tripId]/page.tsx        # redirects to route tab
    │   ├── trip/[tripId]/route/page.tsx
    │   ├── trip/[tripId]/expenses/page.tsx
    │   ├── trip/[tripId]/balances/page.tsx
    │   ├── trip/[tripId]/members/page.tsx
    │   ├── trip/[tripId]/summary/page.tsx
    │   ├── trip/[tripId]/wrapped/page.tsx
    │   ├── offline/page.tsx
    │   ├── manifest.ts
    │   ├── api/suggest/route.ts
    │   ├── api/parse-expense/route.ts
    │   ├── api/draft-route/route.ts
    │   └── api/geocode/route.ts
    ├── components/
    │   ├── ui/                           # shadcn primitives
    │   ├── trip/   (TripHeader, TabBar, ClosedBanner, ConflictDialog, DemoTour, InstallPrompt)
    │   ├── route/  (StopTimeline, StopCard, LegChip, StopSheet, PlaceSearch, RouteMap, SuggestionsPanel, WeatherChip, RouteDraftSheet)
    │   ├── expenses/ (ExpenseList, ExpenseRow, ExpenseSheet, SplitEditor, CategoryChips, MagicAddBar)
    │   ├── balances/ (BalanceList, SettlementList, UpiPayDialog, BudgetBar)
    │   ├── members/ (MemberList, MemberSheet, InviteCard, ActivityFeed)
    │   ├── summary/ (StatTiles, CategoryDonut, DailyBars, PaidVsConsumed, SpendByStop)
    │   └── wrapped/ (WrappedDeck, WrappedCard)
    ├── hooks/      (useSession, useTrip, useTripRealtime, useMutations, useWeather, useSpeech)
    └── lib/
        ├── supabase.ts, types.ts, errors.ts, format.ts, currency.ts
        ├── money/ (split.ts, eligibility.ts, balances.ts, settle.ts, analytics.ts, budget.ts, *.test.ts)
        ├── trip/  (stopForDate.ts, wrapped.ts, parseExpenseLocal.ts, matchMember.ts, *.test.ts)
        ├── geo/   (haversine.ts, estimate.ts, providers.ts, weather.ts)
        ├── server/gemini.ts
        └── upi.ts
public/
    ├── sw.js
    └── icons/ (icon-192.png, icon-512.png, icon-maskable-512.png, apple-touch-icon.png)
```

---

## 5. Money rules (deterministic core)

All functions are pure, take and return integers in minor units, and never use floating point for money.

### 5.1 Eligibility — `eligibility.ts`

```ts
isEligible(member: {activeFrom: string; activeUntil: string | null}, expenseDate: string): boolean
// ISO dates compared lexicographically; both ends inclusive.
defaultParticipants(members, expenseDate): Member[]   // eligible members, ordered by seq
```

- A new member's `active_from` defaults to the join date in the trip's timezone; `joined_at` (timestamp) is recorded separately and never edited (R-T3).
- **Admin may edit `active_from` / `active_until`** of any member. This is the mechanism for "joined on Day 3" and for testing in one sitting.
- Expense form preselects `defaultParticipants`. Ineligible members are shown in a collapsed "Not on the trip that day" group:
  - Member role: disabled, with the reason ("joined 4 Dec").
  - Admin role: selectable; the saved share gets `is_override = true` and shows an "Included by admin" badge (R-E3).
- Shares are a snapshot taken at save. They never change implicitly. When an Admin changes a member's window (or marks them left) and existing non-override shares fall outside it, the app lists those expenses and offers **"Remove from these and re-split"**: equal-split expenses are recomputed among the remaining participants (client computes with `splitEqual`, saves each through `save_expense`); exact-split expenses and expenses where the member is the only participant are listed as "needs manual edit".
- Re-joining clears `active_until`. A single window per member is supported; gaps are handled by deselecting the member manually (documented limitation).

### 5.2 Splitting — `split.ts`

```ts
splitEqual(amountMinor: number, memberSeqs: number[]): Map<seq, shareMinor>
validateExact(amountMinor: number, shares: Map<seq, number>): {ok: true} | {ok: false; diff: number}
```

- **Equal:** `base = floor(amount / n)`, `r = amount − base·n`. Sort participants by `seq` ascending (join order within the trip); the first `r` get `base + 1`, the rest `base`. Sum equals `amount` by construction (R-E5).
- **Exact:** every listed share is an integer ≥ 0; zero shares are dropped; the sum must equal `amount`, otherwise save is blocked and the form shows "₹X left to assign" / "₹X over".
- At least one participant. Amount > 0 and ≤ 10,000,000,00 minor units.
- The payer may or may not be a participant. The payer must be a trip member but need not be eligible on that date (someone can pre-pay a booking).

### 5.3 Balances — `balances.ts`

```ts
computeBalances(members, expenses, shares, payments): Array<{
  memberId, paid, consumed, sent, received, net   // net = paid − consumed + sent − received
}>
```

- `paid` = Σ amount of expenses where `paid_by = member`.
- `consumed` = Σ own shares. A payer's own share is consumed, never a debt to themselves (R-X4).
- `sent` / `received` = Σ recorded settlement payments.
- Invariant asserted in tests: Σ net = 0.

### 5.4 Settlement — `settle.ts`

```ts
simplifyDebts(nets: Array<{memberId, seq, net}>): Array<{from, to, amount}>
```

1. Drop members with `net = 0`. Let `k` be the number left.
2. **Exact minimum when `k ≤ 12`:** bitmask DP. `sum[mask]` = Σ nets in mask. `dp[mask]` = max number of zero-sum groups formed while adding members one at a time: `dp[mask] = max over bit b in mask of dp[mask ^ b]`, plus 1 when `sum[mask] = 0`. Keep a parent pointer. Backtracking from the full mask yields an ordering whose prefix sums hit zero `dp[full]` times; the segments between zeros are independent groups. Minimum transfers = `k − dp[full]`.
3. **Within each group (or over everyone when `k > 12`): greedy.** Debtors sorted by amount owed descending, creditors by amount due descending, ties by `seq`. Repeatedly pay `min(debt, credit)` from the top debtor to the top creditor. A group of size g produces at most g − 1 transfers.
4. Output sorted by `from.seq`, then `to.seq`. Fully deterministic. Circular debts disappear because only nets are used (R-X6).

Recorded payments feed into the nets, so after "mark paid" the remaining plan is recomputed from what is still outstanding.

### 5.5 Analytics — `analytics.ts`

`totalSpend`, `perPerson` (paid, consumed), `byCategory`, `byDay` (every day from first to last expense date, zero-filled, labelled "Day N · 4 Dec"), `byStop` (Σ amount per `expenses.stop_id`, plus an "Unassigned" bucket). Settlement payments are excluded from spend figures.

### 5.6 Currency — `currency.ts`

Supported base currencies and exponents: INR 2, USD 2, EUR 2, GBP 2, AED 2, SGD 2, THB 2, AUD 2, JPY 0. `toMinor("1234.50", "INR") = 123450` parsed from the string (no float multiplication); `formatMoney(minor, currency)` uses `Intl.NumberFormat` (`en-IN` for INR). All expenses are in the trip's base currency.

### 5.7 Budget — `budget.ts`

Optional `trips.budget_per_person_minor` (Admin sets it at creation or in trip settings; null = feature hidden).

```ts
budgetStatus(input: {
  budgetMinor, tripStart, tripEnd, today,
  member: {activeFrom, activeUntil},
  consumedFixedMinor, consumedVariableMinor     // member's own shares, split by is_fixed_cost
}): { allowanceMinor, spentMinor, projectedMinor, pct, state: 'on_track' | 'watch' | 'over' }
```

- `memberDays` = days of the trip inside the member's active window; `allowance = round_half_up(budget × memberDays / tripDays)` (a late joiner gets a prorated budget).
- `elapsed` = member days up to and including `min(today, tripEnd)`, minimum 1.
- `spent = fixed + variable`; `projected = fixed + variable × memberDays / elapsed` (integer division, rounded half up). Fixed costs are not extrapolated.
- `state`: `over` when `spent > allowance`; `watch` when `projected > allowance`; else `on_track`. After the trip ends or closes, `projected = spent`.
- Informational only: it never affects shares, balances or settlement.

### 5.8 Stop tagging — `lib/trip/stopForDate.ts`

`stopForDate(stops, date, tz): stopId | null` gives the stop the group was at on an expense's date:

1. Among stops with an `arrive_at`, take those whose local arrival date ≤ `date`; pick the one latest in route order whose local departure date is null or ≥ `date`.
2. If none matches, pick the last stop in route order whose arrival date ≤ `date`.
3. If no stop has dates, or the date precedes every arrival, return null.

The expense form calls this to prefill a **Where** field (editable, "Auto" tag until touched); the chosen `stop_id` is stored on the expense. Deleting a stop sets its expenses' `stop_id` to null (they show under "Unassigned").

---

## 6. Data model

### 6.1 Enums

```sql
create type trip_status   as enum ('active','closed');
create type member_role   as enum ('admin','member');
create type travel_mode   as enum ('car','bus','train','flight','bike','walk');
create type expense_cat   as enum ('stay','food','transport','activities','shopping','other');
create type split_type    as enum ('equal','exact');
```

### 6.2 Tables (`0001_schema.sql`)

```sql
create table trips (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  origin text not null, destination text not null,
  start_date date not null, end_date date not null check (end_date >= start_date),
  base_currency text not null default 'INR',
  budget_per_person_minor bigint check (budget_per_person_minor > 0),   -- null = no budget
  timezone text not null default 'Asia/Kolkata',
  join_code text not null unique,            -- 6 chars from ABCDEFGHJKMNPQRSTUVWXYZ23456789
  status trip_status not null default 'active',
  closed_at timestamptz, closed_by uuid,
  is_demo boolean not null default false,
  version int not null default 1,
  created_by uuid not null references auth.users,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table members (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references trips on delete cascade,
  user_id uuid references auth.users,        -- null = placeholder, claimable
  seq int not null,                          -- 1,2,3… join order within the trip
  display_name text not null check (char_length(display_name) between 1 and 40),
  role member_role not null default 'member',
  joined_at timestamptz not null default now(),   -- recorded, immutable
  active_from date not null,
  active_until date,                         -- inclusive last charged day; null = still on trip
  left_at timestamptz,
  upi_id text,
  color text not null,                       -- avatar colour from a fixed palette by seq
  unique (trip_id, seq), unique (trip_id, user_id)
);

create table stops (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references trips on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  lat double precision, lng double precision,    -- null when free text
  position double precision not null,            -- fractional ordering
  mode_from_prev travel_mode not null default 'car',  -- how the group reaches this stop; ignored for the first stop
  arrive_at timestamptz, depart_at timestamptz,
  stay_minutes int check (stay_minutes >= 0),
  notes text check (char_length(notes) <= 1000),
  ai_suggestions jsonb, ai_for_name text,
  version int not null default 1,
  created_by uuid, updated_at timestamptz not null default now()
);
create index on stops (trip_id, position);

create table expenses (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references trips on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  amount_minor bigint not null check (amount_minor > 0),
  category expense_cat not null default 'other',
  expense_date date not null,
  paid_by uuid not null references members,
  split split_type not null default 'equal',
  is_fixed_cost boolean not null default false,
  stop_id uuid references stops on delete set null,   -- where it was spent (section 5.8)
  notes text,
  version int not null default 1,
  created_by uuid not null references members,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on expenses (trip_id, expense_date);

create table expense_shares (
  expense_id uuid not null references expenses on delete cascade,
  trip_id uuid not null references trips on delete cascade,   -- denormalised for RLS and realtime filters
  member_id uuid not null references members,
  share_minor bigint not null check (share_minor > 0),
  is_override boolean not null default false,
  primary key (expense_id, member_id)
);

create table settlement_payments (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references trips on delete cascade,
  from_member uuid not null references members,
  to_member uuid not null references members check (to_member <> from_member),
  amount_minor bigint not null check (amount_minor > 0),
  created_by uuid not null references members,
  paid_at timestamptz not null default now()
);

create table activity_log (
  id bigint generated always as identity primary key,
  trip_id uuid not null references trips on delete cascade,
  member_id uuid references members,
  kind text not null,       -- e.g. expense.created, stop.moved, member.left, trip.closed
  summary text not null,    -- human sentence: "Riya added Dinner in Jaipur · ₹2,400"
  created_at timestamptz not null default now()
);
```

- Origin and destination are ordinary stops: `create_trip` inserts two stops (positions 1000 and 2000). The header shows first stop → last stop. A route keeps at least 2 stops (delete is blocked below that).
- **Leg mode lives on the arriving stop** (`mode_from_prev`). Inserting stop X between A and B: X takes B's current mode, B keeps its own. Reordering carries each stop's mode with it; the user can then retap any leg chip.
- Triggers: `bump_version` (before update on trips, stops, expenses: `version = old.version + 1`, `updated_at = now()`); `log_stop_change` (after insert/update/delete on stops → `activity_log`).
- `alter table … replica identity full` on all seven tables and add them to the `supabase_realtime` publication.

### 6.3 Helper functions

```sql
my_member(p_trip uuid) returns members        -- row for auth.uid() in that trip, or null
is_trip_member(p_trip uuid) returns boolean
is_active_member(p_trip uuid) returns boolean -- member and active_until is null
is_trip_admin(p_trip uuid) returns boolean    -- active member with role admin
trip_is_open(p_trip uuid) returns boolean
```

All `security definer`, `stable`, to avoid recursive RLS on `members`.

### 6.4 RLS (`0002_rls.sql`)

RLS enabled on every table. `anon` has no access; `authenticated` (which includes anonymous-sign-in users) gets:

| Table | select | insert / update / delete |
|---|---|---|
| trips | `is_trip_member(id)` | none directly (RPC only) |
| members | `is_trip_member(trip_id)` | none directly (RPC only) |
| stops | `is_trip_member(trip_id)` | `is_active_member(trip_id) and trip_is_open(trip_id)`; `position` changes only via RPC (column-level: revoke update on `position`) |
| expenses, expense_shares | `is_trip_member(trip_id)` | none directly (RPC only) |
| settlement_payments | `is_trip_member(trip_id)` | none directly (RPC only) |
| activity_log | `is_trip_member(trip_id)` | none directly |

Permission matrix (enforced in RPCs and mirrored in the UI):

| Action | Admin | Active member | Left member |
|---|---|---|---|
| View everything in the trip | ✓ | ✓ | ✓ |
| Edit trip settings, close / reopen | ✓ | | |
| Add placeholder member, change roles, edit windows, mark left / rejoined, remove member | ✓ | | |
| Mark **self** as left; edit own name / UPI ID | ✓ | ✓ | name / UPI only |
| Add, edit, reorder, delete stops | ✓ | ✓ | |
| Add expense | ✓ | ✓ | |
| Edit / delete an expense | any | if creator or payer | |
| Include an ineligible member in a split | ✓ | | |
| Record a settlement payment | ✓ | if payer or payee | if payer or payee |
| Delete a settlement payment | ✓ | if they recorded it | if they recorded it |

Invariants: a trip always has ≥ 1 active Admin (the last one cannot leave or be demoted). A member can be hard-removed only when they have no expenses, shares or payments; otherwise they are marked left. When the trip is closed, everything is read-only except settlement payments.

---

## 7. RPC API (`0003_rpc.sql`)

All functions: `security definer`, `set search_path = public`, `revoke all from public`, `grant execute to authenticated`. Each mutating RPC writes one `activity_log` row. Errors are raised with a custom SQLSTATE and mapped in `src/lib/errors.ts`:

| SQLSTATE | Meaning | UI message |
|---|---|---|
| TS401 | Not signed in | "Session expired, rejoin the trip" |
| TS403 | Not allowed for your role | "Only the trip admin can do that" |
| TS404 | Trip / row not found, bad join code | "We couldn't find that trip" |
| TS409 | Version conflict | Conflict dialog (section 8.3) |
| TS410 | Trip is closed | "This trip is closed" |
| TS422 | Validation failed (message carries detail) | Inline detail |

### 7.1 Trips and members

| Function | Behaviour |
|---|---|
| `create_trip(p_name, p_origin, p_destination, p_start, p_end, p_currency, p_timezone, p_display_name, p_origin_geo jsonb, p_dest_geo jsonb) → trip_id` | Generates a unique join code (retry on collision), inserts the trip, the caller as Admin (`seq 1`, `active_from = least(today in tz, p_start)`), and the two stops. |
| `get_trip_preview(p_code) → {trip_id, name, start_date, end_date, status, member_count, already_member, placeholders: [{id, display_name}]}` | Callable by any signed-in user; lets the join page render before membership exists. Code is upper-cased and trimmed. |
| `join_trip(p_code, p_display_name, p_claim_member uuid default null) → trip_id` | Idempotent: returns the trip if already a member. With `p_claim_member`, attaches the caller to that placeholder (keeps its window and history). Otherwise inserts a member with `joined_at = now()`, `active_from = today in trip tz`, next `seq`. Joining a closed trip is allowed (view only) but the member gets no charges. |
| `add_placeholder_member(p_trip, p_display_name, p_active_from date default null) → member_id` | Admin. For people without the app, and for evaluators testing alone. |
| `update_member(p_member, p_display_name, p_role, p_active_from, p_active_until, p_upi_id, p_expected…)` | Admin for any field; a member may change only their own name and UPI ID. Enforces `active_until >= active_from` and the last-admin invariant. Returns `{affected_expense_ids}`: non-override shares now outside the window. |
| `mark_left(p_member, p_last_day date default today)` / `mark_rejoined(p_member)` | Admin, or self for `mark_left`. Sets / clears `active_until` and `left_at`. Returns `affected_expense_ids` like above. |
| `remove_member(p_member)` | Admin; only when the member has no financial rows. |
| `update_trip(p_trip, p_fields jsonb, p_expected_version)` | Admin; name, dates, per-person budget, currency (currency only while there are no expenses). |
| `close_trip(p_trip)` / `reopen_trip(p_trip)` | Admin; sets status, `closed_at`, `closed_by`. |

### 7.2 Stops

Direct table writes (RLS) for insert, field edits and delete; edits use the optimistic `version` check (section 8.3). Position is server-computed:

| Function | Behaviour |
|---|---|
| `add_stop(p_trip, p_after_stop uuid, p_fields jsonb) → stop` | Locks the trip row (`select … for update`), sets `position` to the midpoint between `p_after_stop` and its current successor (or +1000 at the end, or half the first position when `p_after_stop` is null). New stop's `mode_from_prev` = successor's mode when one exists. |
| `move_stop(p_stop, p_after_stop uuid) → stop` | Same lock and midpoint logic. If the gap falls below 1e-6, renumbers the whole trip to 1000, 2000, … in the same transaction. |
| `delete_stop(p_stop)` | Rejects with TS422 when only 2 stops remain. |
| `add_stops_bulk(p_trip, p_after_stop uuid, p_stops jsonb) → stop[]` | Used by the AI route draft. Inserts up to 10 stops in the given order, evenly spaced between `p_after_stop` and its successor, under the same trip lock; one activity-log row ("Aman added 3 stops from an AI draft"). |

Because position is always computed under the trip lock from current data, two people inserting or reordering at once both succeed and every client converges on the same order (R-X7, R-X8).

### 7.3 Expenses and payments

`save_expense(p_trip, p_expense jsonb, p_shares jsonb, p_expected_version int default null) → expense`

- `p_expense`: `{id?, title, amount_minor, category, expense_date, paid_by, split, is_fixed_cost, stop_id?, notes}`; `p_shares`: `[{member_id, share_minor}]`. A non-null `stop_id` must belong to the trip (TS422).
- Checks, in order: caller is an active member (TS403); trip open (TS410); on update, caller is Admin, creator or payer (TS403) and `version = p_expected_version` (TS409); payer and all share members belong to the trip; ≥ 1 share; no duplicates; all shares > 0; **Σ shares = amount_minor** (TS422); for `equal`, `max(share) − min(share) ≤ 1`; each share member is eligible on `expense_date`, otherwise the caller must be Admin and the share is stored with `is_override = true` (TS403 for non-admins).
- Upserts the expense and replaces all its shares in one transaction, so a reader never sees an expense whose shares do not add up.

`delete_expense(p_expense, p_expected_version)`: same permission and version checks.

`record_payment(p_trip, p_from, p_to, p_amount_minor) → payment` and `delete_payment(p_payment)`: allowed while closed; permission per the matrix.

---

## 8. Sync, realtime and concurrency

### 8.1 Loading

`useTrip(tripId)` runs six queries in parallel (trip, members, stops, expenses, shares, payments) under keys `['trip', id, entity]`; activity log is loaded lazily on the Members tab (latest 50). Balances, settlements and charts are derived in memory with `useMemo` from those caches, so they are always consistent with what is on screen.

### 8.2 Realtime

`useTripRealtime(tripId)`, mounted in the trip layout: one channel `trip:{id}` with a `postgres_changes` listener per table (`filter: trip_id=eq.{id}`, or `id=eq.{id}` for `trips`). Any event invalidates the matching query key (debounced 150 ms to coalesce bursts such as an expense plus its shares). Also:

- Realtime Presence on the same channel → small avatar stack "3 online" in the header.
- Fallbacks: refetch on window focus and reconnect, and a 20 s polling interval while the tab is visible. This guarantees the "refresh-based sync" minimum even if websockets are blocked.
- A subtle "Live" / "Reconnecting…" dot in the header reflects channel status.

### 8.3 Concurrent edits (R-X7)

- **Expenses and trip settings:** RPC with `p_expected_version`. On TS409 the client refetches and shows a **Conflict dialog**: "Riya changed this while you were editing", with the latest values next to yours and two buttons: *Keep mine* (resubmit with the new version) or *Use theirs* (discard).
- **Stop field edits:** `update … where id = ? and version = ?` followed by `select`; zero rows returned means conflict → same dialog.
- **Stop order:** server-computed positions (7.2), no conflict possible.
- **Deletes vs edits:** editing a row someone deleted returns TS404 → toast "This was deleted by someone else" and the sheet closes.
- Mutations are optimistic only for stop reordering and leg-mode changes (instant feel); everything else waits for the server (sub-second) and shows a pending state on the button.

---

## 9. Screens and flows

Mobile first (360 px baseline). On ≥ 1024 px the trip shell becomes a left sidebar with the tabs and a two-column content area (e.g. timeline + map side by side).

### 9.1 Session bootstrap

On first load `useSession` calls `supabase.auth.getSession()`; if none, nothing happens until the user creates or joins, at which point `signInAnonymously()` runs. The last used display name is remembered in localStorage to prefill forms. "Continue with Google" (shown only when `NEXT_PUBLIC_ENABLE_GOOGLE_AUTH=true`) calls `linkIdentity({provider: 'google'})` for an anonymous user so their seats carry over; if that Google account already exists, fall back to `signInWithOAuth`. A "My trips" list on the landing page shows the trips the current user belongs to.

### 9.2 Landing `/`

- Hero: product name, one-line pitch, three feature bullets.
- Primary button **Create a trip** → sheet with: trip name, origin (PlaceSearch), destination (PlaceSearch), start and end date, base currency (default INR), optional budget per person, your name. Submit → `create_trip` → `/trip/{id}/route`. A checkbox "Draft the stops with AI" (shown when Gemini is configured) opens the RouteDraftSheet (11.7) right after creation.
- **Install app** button (11.11) when the browser offers installation.
- **Join with a code**: 6-character input → `/join/{code}`.
- **Try the demo trip**: calls `create_demo_trip` (section 11.4) → opens it.
- **My trips**: cards with name, dates, member count, status chip.

### 9.3 Join `/join/[code]`

Calls `get_trip_preview`. States: loading skeleton; not found (with "check the code" help); already a member → redirect; otherwise a card with trip name, dates, member count, a name field, and, when placeholders exist, "Are you one of these?" chips to claim a seat. Submit → `join_trip` → `/trip/{id}/route`. A closed trip shows "This trip has ended; you can still view it".

### 9.4 Trip shell `/trip/[tripId]`

- Header: trip name, "Delhi → Udaipur · 1–6 Dec", status chip, live dot, presence avatars, share button (copies invite link; native share sheet on mobile).
- Bottom tab bar: **Route · Expenses · Balances · People · Summary**.
- Floating **+ Expense** button on every tab while the trip is active and the user is an active member.
- Closed banner: "Trip closed on 6 Dec by Aman · View summary" (+ *Reopen* for Admin).
- Non-member visiting the URL → redirected to a "You're not in this trip, ask for the invite link" page.
- A **"?"** button in the header replays the guided tour (11.5); on a demo trip the tour starts automatically on first open.

### 9.5 Route tab

- **Timeline** of StopCards in order. Each card: index badge, name, arrival → departure (or "Add dates"), stay duration, notes preview, drag handle, a **WeatherChip** (11.10) and a **spend chip** ("₹11,400 spent here", from `byStop`; tapping it opens the Expenses tab filtered to that stop).
- **Draft with AI** button above the timeline (11.7).
- Between consecutive cards a **LegChip**: mode icon + label + estimate ("Train · 268 km · ~4 h 30 m"). Tapping opens a 6-option mode picker; choosing writes `mode_from_prev` on the arriving stop (optimistic) (R-R3, R-X9).
- A small **"+"** button sits on every leg and after the last stop → StopSheet in *add* mode with `after_stop` prefilled (R-R2, R-X8).
- **StopSheet** (add / edit): PlaceSearch for name (free text allowed), arrival datetime, departure datetime, stay duration (auto-filled from the two datetimes, editable in days/hours when datetimes are blank), notes, mode to reach this stop, delete button (confirm dialog).
  - Validation: departure ≥ arrival; warning (not blocking) when arrival is before the previous stop's departure.
- **Reorder:** drag by the handle (dnd-kit, long-press on touch) → `move_stop`. Also "Move up / Move down" in the card menu for accessibility.
- **RouteMap:** numbered markers for stops with coordinates, polylines between consecutive located stops styled by mode (solid road, dashed rail, dotted walk, arc-like dashed for flight), auto-fit bounds; a "3 stops have no location" hint when some are free text. Collapsible on mobile (160 px strip → full screen). A **Route | Spend** toggle switches the markers to spend bubbles (11.9).
- **Totals row:** total distance and travel time across legs.
- **SuggestionsPanel** in the stop detail view: "Ideas for Jaipur" → places to visit, local food, tips (section 11.2).
- Empty state is impossible (always ≥ 2 stops); a hint card invites adding intermediate stops.

### 9.6 Expenses tab

- **List** grouped by day, newest first: "Day 2 · Wed 2 Dec · ₹2,400". Row: category icon, title, "Riya paid · split 3 ways", amount, your impact ("you owe ₹800" in red / "you lent ₹1,600" in green / "not involved" in grey). Badges: *Fixed cost*, *Included by admin*.
- Filter chips by category and by person; search by title.
- A pinned **Fixed costs** section at the top for `is_fixed_cost` items.
- Filter by stop as well ("Spent in Jaipur").
- **ExpenseSheet** (add / edit), designed for few taps (R-F4):
  0. **MagicAddBar** at the top in add mode (11.6): one text field with a mic button, "Riya paid 2400 for dinner, split with everyone" → fills the fields below.
  1. Amount: large numeric input, focused on open, currency prefix.
  2. Title, with quick-pick chips per category (Dinner, Cab, Tickets…).
  3. Category chips (6).
  4. Date: defaults to today clamped into the trip range; chips "Today / Yesterday / Pick".
  5. Paid by: avatar row, defaults to you.
  6. Split: segmented control **Equal | Exact**.
     - Equal: member checkboxes, default = eligible members on that date; live per-person preview including the rounding paise.
     - Exact: amount field per member; running "₹X left to assign"; "Split the rest equally" helper.
     - Ineligible group behaves per section 5.1.
  7. Where: stop picker prefilled by `stopForDate` (5.8), collapsed by default as "At Jaipur · Auto".
  8. "This is a fixed / pre-booked cost" toggle (R-E4): date defaults to the trip start (editable), participants are picked explicitly from all members with eligible ones preselected.
  - Changing the date re-evaluates the default selection until the user has touched the participant list.
  - Save → `save_expense`. Minimum path for a typical expense: amount, title, Save.
- Tapping a row opens details (who owes what, created by, last edited) with Edit / Delete when permitted.
- Empty state: illustration + "No expenses yet. Add the first one" button.

### 9.7 Balances tab (R-B1)

- **Your card:** "You are owed ₹4,900" / "You owe ₹1,700" / "You're settled up".
- **BudgetBar** (when a budget is set, 5.7): "₹5,783 of ₹8,000 · projected ₹7,900 · On track", coloured by state, with a marker at the projected value. The Admin sees a compact bar for every member.
- **Everyone:** sorted list with diverging bars (green right, red left), each row expandable to show paid, consumed, sent, received.
- **Suggested settlements** right now (from 5.4): "Karan → Aman ₹2,900" rows, each with **Pay via UPI** (when applicable) and **Mark paid**.
- **Recorded payments** list with undo.
- Updates live as expenses change.

### 9.8 People tab

- **InviteCard:** join code in large type, copy-link button, QR code, share button.
- **Member list:** avatar, name, role chip, status ("On trip since 1 Dec", "Joined 4 Dec, 6:12 pm", "Left 5 Dec"), placeholder tag.
- **MemberSheet** (Admin, or self for own fields): name, UPI ID, role, *On trip from* date, *Left on* date, **Mark as left** / **Mark as rejoined**, **Remove**. After saving a window change that affects past shares, the "Remove from these and re-split" dialog (5.1) lists the affected expenses.
- **Add person without the app** (Admin) → placeholder.
- **Trip settings** (Admin): edit name / dates, **Close trip** (confirm dialog explaining read-only), Reopen.
- **Activity feed:** latest 50 entries with relative time.

### 9.9 Summary tab (R-S1..S5)

Always available as live insights; when the trip is closed it is the landing tab and is headed "Final summary".

1. **Stat tiles:** total trip cost, number of expenses, cost per day, your share.
2. **Per-person table:** paid, consumed, net, for every member.
3. **Category donut** with legend and amounts (and a table fallback for accessibility).
4. **Day-wise bar chart**, one bar per trip day, stacked by category.
5. **Paid vs consumed:** grouped horizontal bars per person.
6. **Settlement plan:** "Karan pays Aman ₹2,900" cards, count line ("3 payments settle everything"), UPI and mark-paid actions, paid items struck through with a tick. When all are paid: "All settled 🎉".
7. **Spend by stop:** horizontal bars per stop in route order, plus "Unassigned".
8. **Budget vs actual** per person, when a budget is set.
9. **Share summary:** copies / shares plain text (totals + settlement lines) for WhatsApp.
10. **Trip Wrapped** banner → `/trip/{id}/wrapped` (11.8).

---

## 10. Design system (R-F1..F4)

- **Typography:** Plus Jakarta Sans (headings), Inter (body) via `next/font`; tabular numerals for money.
- **Colour tokens (CSS variables, light + dark):** primary indigo `#1E1B6B`-family, accent orange `#F58A1F`-family (echoing the brief), success green for "is owed", danger red for "owes", neutral slate surfaces. Category colours: a fixed six-colour palette reused in chips and charts. Member avatar colours: fixed 10-colour palette by `seq`.
- **Spacing and shape:** 4 px grid, 16 px page gutter, 12 px card radius, 44 px minimum touch targets.
- **Components:** bottom sheets on mobile / dialogs on desktop for all forms; toasts (sonner) for results and errors.
- **States:** skeletons for every list and chart; explicit empty states with one primary action; error boundary per tab with "Retry"; offline banner when `navigator.onLine` is false.
- **Accessibility:** labelled inputs, focus rings, colour never the only signal (+/− signs and words alongside red/green), reduced-motion respected.
- **Money display:** always currency symbol + grouped digits; negative shown as "owes ₹X", never a bare minus.

---

## 11. Extras

### 11.1 Map and travel estimates

- `/api/geocode?q=` → Photon (`limit=5`, biased to India when the query is short), mapped to `{name, label, lat, lng}`; on failure, Nominatim with a generic `User-Agent`. Responses cached in memory and with `Cache-Control: s-maxage=86400`. PlaceSearch debounces 350 ms, min 3 characters, and always offers "Use '<typed text>' as is".
- `estimateLeg(from, to, mode)` in `lib/geo/estimate.ts`, client-side, cached by TanStack Query on `(coords, mode)`:

| Mode | Distance | Duration |
|---|---|---|
| car | OSRM driving distance | OSRM duration |
| bus | OSRM distance | OSRM duration × 1.3 |
| bike | OSRM distance | OSRM duration × 1.15 |
| train | haversine × 1.2 | distance ÷ 60 km/h |
| flight | haversine | distance ÷ 700 km/h + 1 h 30 m |
| walk | haversine × 1.3 | distance ÷ 5 km/h |

  OSRM failure or timeout (4 s) → haversine × 1.3 at 45 km/h, labelled "approx". Missing coordinates → chip shows the mode only.

### 11.2 AI suggestions (Gemini)

- `POST /api/suggest` body `{stopName, tripName, month, stayMinutes}` with `Authorization: Bearer <supabase access token>`; the route verifies the token with `supabase.auth.getUser`.
- Calls Gemini with a JSON response schema; output validated with zod: `{places: [{name, why}] (≤5), food: [{name, what}] (≤4), tips: string[] (≤3)}`.
- The client stores the result on the stop (`ai_suggestions`, `ai_for_name`) so the whole group sees it and it is not regenerated unless the stop name changes or someone taps "Refresh".
- Failure modes: no key configured → panel hidden entirely; 429 / timeout (10 s) / invalid JSON → "Suggestions are unavailable right now" with Retry. Nothing else on the page depends on it.
- The LLM never sees or produces amounts.

### 11.3 UPI settle-up

- Members can save a UPI ID (validated `^[\w.\-]{2,}@[a-zA-Z]{2,}$`).
- When the trip currency is INR and the payee has a UPI ID, each settlement row shows **Pay via UPI**: on mobile a deep link `upi://pay?pa={vpa}&pn={name}&am={amount with 2 decimals}&cu=INR&tn=TripSplit%20{trip}`; on desktop a QR of the same URI.
- **Mark paid** → `record_payment`; balances and the remaining plan update for everyone in real time.

### 11.4 Demo trip (`0004_demo.sql`)

`create_demo_trip() → trip_id` builds a fresh private copy for the caller, who takes Aman's seat as Admin; Riya, Karan and Neha are placeholders. `is_demo = true`, name "Rajasthan Trip (demo)". Day 1 = today − 5, Day 6 = today, trip left **active** so evaluators can keep editing and close it themselves.

Route: Delhi (28.6139, 77.2090) → *train* → Jaipur (26.9124, 75.7873) → *car* → Ajmer (26.4499, 74.6399) → *car* → Pushkar (26.4897, 74.5511) → *bus* → Udaipur (24.5854, 73.7125).

Members: Aman, Riya, Karan active from Day 1; Neha active from Day 4.

| # | Day | Title | Category | Amount | Paid by | Split |
|---|---|---|---|---|---|---|
| 1 | 1 | Jaipur hotel (fixed) | stay | 9,000.00 | Aman | equal: A, R, K → 3,000 each |
| 2 | 1 | Train Delhi → Jaipur | transport | 1,350.00 | Karan | equal: A, R, K → 450 each |
| 3 | 2 | Dinner in Jaipur | food | 2,400.00 | Riya | equal: A, R, K → 800 each |
| 4 | 3 | Amber Fort tickets | activities | 1,000.00 | Aman | equal: A 333.34, R 333.33, K 333.33 |
| 5 | 4 | Scooter rental | transport | 1,200.00 | Karan | equal: A, R, K, N → 300 each |
| 6 | 5 | Pushkar café | food | 1,850.00 | Neha | exact: A 500, R 450, K 400, N 500 |
| 7 | 5 | Souvenirs | shopping | 900.00 | Riya | equal: R, N → 450 each |
| 8 | 6 | Udaipur boat ride | activities | 1,600.00 | Aman | equal: A, R, K, N → 400 each |

Expected results (also a unit-test fixture):

| | Paid | Consumed | Net |
|---|---|---|---|
| Aman | 11,600.00 | 5,783.34 | +5,816.66 |
| Riya | 3,300.00 | 6,183.33 | −2,883.33 |
| Karan | 2,550.00 | 5,683.33 | −3,133.33 |
| Neha | 1,850.00 | 1,650.00 | +200.00 |

Total 19,300.00. By category: stay 9,000 · food 4,250 · activities 2,600 · transport 2,550 · shopping 900. By day: 10,350 · 2,400 · 1,000 · 1,200 · 2,750 · 1,600. Settlement (3 payments): Karan → Aman 3,133.33; Riya → Aman 2,683.33; Riya → Neha 200.00.

The demo trip also sets `budget_per_person_minor = 8,000.00`, gives every stop arrival and departure datetimes (Delhi Day 1; Jaipur Day 1–3; Ajmer Day 3–4; Pushkar Day 4–5; Udaipur Day 5–6) and tags each expense with its stop (1–4 Jaipur, 5 Ajmer, 6–7 Pushkar, 8 Udaipur), so the budget bars, spend-by-stop view and Trip Wrapped are populated from the first click. Expected spend by stop: Jaipur 13,750 · Ajmer 1,200 · Pushkar 2,750 · Udaipur 1,600.

### 11.5 Guided demo tour

- `DemoTour` built on `driver.js`. Starts automatically the first time a demo trip is opened (flag `tour:{tripId}` in localStorage), and from the header "?" on any trip. Skippable at every step, with a step counter.
- Steps navigate between tabs and highlight real elements (`data-tour="…"` attributes):
  1. Route timeline: "A multi-stop route everyone shares."
  2. A leg chip: "Tap to change how you travel between two stops."
  3. A "+" between stops: "Insert a stop anywhere, even mid-trip."
  4. The **+ Expense** button and MagicAddBar: "Add an expense in a few taps, or just say it."
  5. Balances list: "Live balances; Neha joined on Day 4, so she isn't charged for the Jaipur hotel."
  6. People tab, Neha's row: "Admins control when someone joined or left."
  7. Trip settings **Close trip**: "Close the trip to get the final summary and the minimum set of payments."
  8. Summary / Wrapped: "Charts, settlement and a shareable recap."
- If a target element is missing (e.g. Gemini off), that step is skipped.

### 11.6 Magic add (text or voice → prefilled expense)

- **Input:** MagicAddBar text field + mic button (`useSpeech`: Web Speech API, `en-IN`, interim transcript shown live; button hidden when the API is absent).
- **`POST /api/parse-expense`** body `{text, today, tripStart, tripEnd, currency, members: [display names], categories}`. Gemini returns JSON validated by zod:

```ts
{ title: string | null, amount: string | null,          // decimal string exactly as stated
  category: ExpenseCat | null, date: string | null,     // ISO, resolved from "yesterday", "day 2", "on the 4th"
  paid_by: string | null,                               // a member name, or "me"
  participants: 'all' | string[] | null,                // names; "everyone except Karan" → explicit list
  split: 'equal' | 'exact' | null,
  exact: Array<{name: string, amount: string}> | null }
```

- **Mapping (client, deterministic):** `matchMember(name, members)`: case-insensitive exact → unique prefix → unique Levenshtein distance ≤ 1; "me" / "I" → current member; ambiguous or unknown names are left unset. `amount` goes through `toMinor`. `participants: 'all'` → `defaultParticipants(date)` (eligibility still applies; the LLM cannot include a late joiner).
- **Result:** the normal ExpenseSheet fields are filled; filled fields get a brief highlight and a "✨ from your sentence" tag; anything unresolved is outlined with "couldn't tell who paid". Nothing is saved until the user taps **Save**, and `splitEqual` / `validateExact` run exactly as for manual entry.
- **Fallback without Gemini** (`parseExpenseLocal.ts`, also used on any API failure): regex for `<name|I> paid <amount> for <title>`, optional `split (with|between|among) <names|everyone|all>`; category guessed from a keyword table (dinner/lunch/chai → food, cab/auto/fuel/train → transport, hotel/hostel → stay, ticket/entry → activities). So the feature works with the key unset.
- Examples that must parse (tests for the local parser, manual checks for Gemini): "Riya paid 2400 for dinner split with everyone", "I paid 1200 scooter rental yesterday", "Karan paid 900 for tickets between Karan and Neha", "cab 350".

### 11.7 AI route draft

- Entry points: checkbox in the create-trip sheet, and **Draft with AI** on the Route tab. Opens **RouteDraftSheet** with a prompt field prefilled "{n} days from {origin} to {destination}" and chips ("heritage", "food", "relaxed pace", "budget").
- **`POST /api/draft-route`** body `{prompt, origin, destination, startDate, endDate, existingStops: [names]}` → zod-validated `{stops: Array<{name, region, nights: number, mode_from_prev: TravelMode, note: string}>}` (1–8 intermediate stops, excluding origin and destination and anything already on the route).
- The client geocodes each proposed stop through `/api/geocode` (`"{name}, {region}"`), then shows a preview list: checkbox per stop, mode chip, nights, note, a mini map, and a warning icon where geocoding failed (still addable as free text).
- **Add selected** → `add_stops_bulk` inserting after the origin (or after a stop the user picks). Arrival / departure datetimes are proposed by walking forward from the trip start using `nights`, only when the existing route has no dates that would conflict; otherwise dates are left blank. Everything remains editable; nothing is added without the tap.
- Failure → "Couldn't draft a route right now" with Retry; manual route editing is unaffected.

### 11.8 Trip Wrapped

- Route `/trip/{id}/wrapped`: a full-screen, swipeable deck (tap / arrow keys / swipe; progress dots) of bold single-stat cards in the brand gradient. Available any time ("so far"), promoted with a banner once the trip is closed.
- All stats come from `lib/trip/wrapped.ts` (pure, tested), computed from the same analytics as the Summary:
  1. **Cover:** trip name, dates, "5 stops · 4 travellers · 6 days".
  2. **Total spend** and cost per person per day.
  3. **Distance:** total km across legs, modes used, cost per km (hidden when coordinates are missing).
  4. **Biggest day** and what drove it (its largest expense).
  5. **Top category** with percentage.
  6. **Priciest stop** (from `byStop`).
  7. **The banker:** who paid the most up front. **The feather:** smallest consumption per active day.
  8. **Biggest single expense.**
  9. **Settled in N payments** ("instead of M separate debts", where M = number of distinct debtor→creditor pairs before simplification).
- Ties break by `seq`. Cards whose data is absent are skipped.
- **Share:** each card (and a one-page poster version) renders to PNG with `html-to-image`; `navigator.share({files})` where supported, download otherwise. The image carries the app name and URL.

### 11.9 Spend on the map

- `expenses.stop_id` (5.8) drives everything; no extra storage.
- RouteMap **Spend** mode: each located stop is a circle with radius ∝ √spend (clamped 14–44 px), labelled with the amount; tapping shows a popup with the category split for that stop and a "View expenses" link.
- StopCard spend chip, Expenses filter by stop, Summary "Spend by stop" bars, Wrapped "priciest stop".
- An "Unassigned" bucket covers expenses with no stop; the expense detail offers "Set where".

### 11.10 Weather per stop

- `lib/geo/weather.ts` calls Open-Meteo's forecast endpoint from the browser (`daily=weather_code,temperature_2m_max,temperature_2m_min`, `timezone=auto`) for each stop that has coordinates and an arrival date within the forecast horizon (today … +15 days). Cached 1 h per `(lat, lng, date)` rounded to 2 decimals.
- **WeatherChip** on the StopCard: icon from a WMO-code → lucide icon map, "24° / 11°", tooltip with the condition name and date. For stops with no date in range: today's weather labelled "now". No coordinates, out of range, or request failure → chip not rendered.

### 11.11 Installable PWA

- `app/manifest.ts`: name "TripSplit", short name, `display: standalone`, `start_url: /`, theme and background colours from the design tokens, icons 192 / 512 / maskable 512; `apple-touch-icon` and `theme-color` in metadata.
- `public/sw.js`, registered from `providers.tsx` in production only. Deliberately conservative so deploys never go stale: precache `/offline` and the icons; navigation requests are network-first with `/offline` as fallback; no caching of API, Supabase or Next data requests.
- `/offline`: branded "You're offline. Your trip is safe; reconnect to see the latest." with a Retry button.
- **InstallPrompt:** captures `beforeinstallprompt` and shows an "Install app" button on the landing page and in the trip menu; on iOS Safari shows a one-line "Share → Add to Home Screen" hint instead. Hidden when already running standalone.
- No offline writes (out of scope); the existing offline banner covers the in-app case.

### 11.12 Per-person budget

- Logic in 5.7; schema field `trips.budget_per_person_minor`; set at creation or in trip settings (Admin).
- UI: BudgetBar on the Balances tab, a "Budget vs actual" block in the Summary, and a one-time toast per session when the current user's state changes to `watch` or `over` ("You're projected to go ₹900 over budget").

### 11.13 Smaller extras (cheap, already implied above)

Realtime sync + presence, activity log, placeholder members with seat claiming, conflict dialog, WhatsApp summary share, dark mode, invite QR.

---

## 12. Environment, dev and deployment

### 12.1 Environment variables (`.env.example`)

```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=      # publishable / anon key, safe for the browser
NEXT_PUBLIC_ENABLE_GOOGLE_AUTH=false
GEMINI_API_KEY=                            # server only; optional
GEMINI_MODEL=
SUPABASE_DB_URL=                           # local only, for scripts/db-push.sh; never set on Vercel
```

`.gitignore` covers `.env*` except `.env.example`. No service-role key is used anywhere.

### 12.2 Local development in podman

`scripts/n` runs any command in `docker.io/library/node:24` with the project mounted:

```
podman run --rm -it --userns=keep-id -v "$PWD":/app:Z -v tripsplit-npm:/home/node/.npm \
  -w /app -p 3000:3000 --env-file .env.local docker.io/library/node:24 "$@"
```

Usage: `./scripts/n npm install`, `./scripts/n npm run dev -- -H 0.0.0.0`, `./scripts/n npm test`. `scripts/db-push.sh` runs `npx supabase db push --db-url "$SUPABASE_DB_URL"` in the same container. Development targets the hosted Supabase project directly (no local Supabase stack).

### 12.3 One-time setup needed from you (all free, no card)

1. **Supabase:** create a project → Authentication → Sign In / Providers → enable **Anonymous sign-ins** → copy project URL, publishable key and the database connection string into `.env.local`.
2. **GitHub:** run `! gh auth login`; I create a public repo and push.
3. **Vercel:** "Import Project" from the GitHub repo in the dashboard, add the env vars (not `SUPABASE_DB_URL`), deploy. Then add the Vercel URL to Supabase → Authentication → URL Configuration.
4. **Gemini:** free API key from Google AI Studio.
5. **Optional Google sign-in:** OAuth client in Google Cloud Console, plugged into Supabase's Google provider; set `NEXT_PUBLIC_ENABLE_GOOGLE_AUTH=true`.

Operational notes: free Supabase projects pause after about a week of inactivity, so open the app periodically until evaluation ends. Anonymous sign-ins are rate limited per IP per hour; raise the limit in Auth → Rate Limits before submission since evaluators may open many sessions.

---

## 13. Build order and timeline

| # | Milestone | Done when | Target |
|---|---|---|---|
| 0 | Save `SPEC.md`, `git init`, scaffold Next.js in container, Tailwind + shadcn, `.env.example`, scripts | Dev server renders the landing shell | 7 Dec evening |
| 1 | Money core + Vitest suite (section 14.1) | All unit tests green | 7 Dec evening |
| 2 | Migrations 0001–0003 applied to Supabase | RPCs callable from SQL editor | 7 Dec night |
| 3 | Session, create trip, join, People tab | Two browsers in one trip | 7 Dec night |
| 4 | Route tab without map (CRUD, insert, reorder, modes) | R-R1..R5 pass | 7 Dec night |
| 5 | Expenses tab + Balances tab | R-E1..E5, R-B1 pass | 8 Dec morning |
| 6 | Realtime + conflict handling | Changes appear across browsers unprompted | 8 Dec morning |
| 7 | Close trip + Summary | R-S1..S5 pass | 8 Dec morning |
| 8 | **First production deploy** + smoke test | Public URL works end to end | 8 Dec ~11:00 |
| 9 | Demo trip (with budget, stop dates, stop tags), UPI + mark paid | Works on the live URL | 8 Dec 11:45 |
| 10 | Map + estimates, spend on the map, stop tagging in the expense form | Works on the live URL | 8 Dec 12:45 |
| 11 | Budget (logic, bar, summary block) + weather chip + PWA (manifest, icons, SW, install prompt) | Works on the live URL; Lighthouse reports installable | 8 Dec 13:30 |
| 12 | Gemini helper + Magic add (with local fallback and voice) | Example sentences fill the form | 8 Dec 14:30 |
| 13 | AI route draft + stop suggestions | Draft adds stops on the live URL | 8 Dec 15:15 |
| 14 | Trip Wrapped deck + share image | Deck renders for the demo trip | 8 Dec 16:00 |
| 15 | Guided demo tour (last, so its targets are final) | Tour completes end to end on the demo trip | 8 Dec 16:30 |
| 16 | Polish pass (mobile, states), README + screenshots | Section 14 checklist complete | 8 Dec 17:15 |
| 17 | Final verification on live site, submit | Submitted | 8 Dec 17:40 |

The schema fields for round-2 extras (`budget_per_person_minor`, `stop_id`) and `add_stops_bulk` ship in milestone 2, so no later migration is needed. Deploy after every milestone from 8 onward; a feature counts only once it works on the live URL.

**Cut line if behind** (drop in this order): presence avatars → Google sign-in → dark mode → exact-minimum DP (keep greedy) → OSRM (keep haversine) → voice input (keep typed Magic add) → Wrapped image sharing (keep the deck) → stop suggestions panel → weather. The eight round-2 extras were explicitly requested, so each is reduced to its simplest working form before being dropped. Nothing in Section 4 or 5 of the brief is cuttable.

**Schedule risk:** this is a full plan for the remaining hours. Milestones 1–8 (the base score) take priority over every extra; if milestone 8 slips past 12:00 on 8 Dec, apply the cut line immediately rather than compressing the polish and verification time.

---

## 14. Verification

### 14.1 Unit tests (`./scripts/n npm test`)

- `split`: 100 ÷ 3 → 34, 33, 33; 1 paise ÷ 3 → 1, 0 dropped handling (participants with a 0 share are rejected: amount must be ≥ number of participants); remainder goes to lowest `seq`; property test over random amounts and group sizes: Σ shares = amount and max − min ≤ 1.
- `validateExact`: under, over, exact, zero rows dropped.
- `eligibility`: before window, first day, last day (inclusive), after `active_until`, open-ended.
- `balances`: payer inside the split, payer outside the split, payments applied, Σ net = 0.
- `settle`: A→B→C→A cycle of equal amounts → no transfers; two independent pairs → 2 transfers (greedy alone could give 3); all zero → empty; 13+ members falls back to greedy with ≤ n − 1 transfers; deterministic output on shuffled input; property test: applying the transfers zeroes every net.
- Fixtures: the PDF sample (three expenses → Aman +4,900, Riya −1,700, Karan −2,900, Neha −300; Karan → Aman 2,900, Riya → Aman 1,700, Neha → Aman 300) and the demo trip table in 11.4.
- `analytics`: category and day totals for the demo fixture; zero-filled days.
- `currency`: `toMinor` on "0.1", "1234.5", "1,234.50", JPY; rejects 3 decimals for INR.
- `budget`: full-trip member on track / watch / over; late joiner gets a prorated allowance; fixed costs not extrapolated; day 1 (elapsed = 1); after trip end projected = spent.
- `stopForDate`: date inside a stay, on a travel day between stops, before the first arrival (null), no dated stops (null), overlapping stays (later in route order wins).
- `byStop`: demo fixture gives Jaipur 13,750 · Ajmer 1,200 · Pushkar 2,750 · Udaipur 1,600; deleted stop → Unassigned.
- `wrapped`: demo fixture values for every card; ties break by `seq`; cards with missing data are omitted.
- `parseExpenseLocal` + `matchMember`: the four example sentences in 11.6; unknown name left unset; ambiguous prefix left unset; "everyone" respects eligibility on the parsed date.

### 14.2 Edge-case script (two browser profiles, run locally and again on the live URL)

| ID | Steps | Expected |
|---|---|---|
| R-X1 | Add member, set *On trip from* = Day 3; add a Day 2 expense | Member is not preselected and, for a non-admin, not selectable; balance unchanged. As Admin, include them → "Included by admin" badge and their balance moves. |
| R-X2 | Mark a member left on Day 4; add a Day 5 expense | Member excluded by default; earlier shares untouched. |
| R-X3 | Split an expense between 2 of 4 people | Only those two (and the payer) change balance. |
| R-X4 | Payer included in an equal split of 3 | Payer's net rises by 2/3 of the amount, not the full amount. |
| R-X5 | ₹100 split 3 ways; ₹1,000 split 3 ways | Shares 33.34 / 33.33 / 33.33 and 333.34 / 333.33 / 333.33; detail view total equals the expense. |
| R-X6 | A pays for B, B pays for C, C pays for A, equal amounts | Settlement plan is empty ("All settled"). |
| R-X7 | Open the same expense in both browsers, save different edits | Second save gets the conflict dialog; chosen version persists; shares still sum to the total. Both add an expense at the same moment → both exist. |
| R-X8 | Browser 1 inserts a stop between stops 2 and 3 | Browser 2 shows the new order without refresh; both insert at the same gap at once → both stops exist, same order on both screens. |
| R-X9 | Change a leg's mode | Persists after reload and appears in the other browser. |

### 14.3 End-to-end scenario

Replay the brief's Section 9 on the live site: create "Rajasthan Trip", route Delhi → Jaipur → Pushkar → Udaipur with train / cab / bus, invite two members, add the hotel as a fixed cost, add the dinner, insert Ajmer, join a fourth member with a Day 4 window, add the scooter rental, close the trip, and confirm the totals and settlement match the PDF-sample fixture in 14.1.

### 14.4 Release checks

- `npm run lint`, `npm run build`, `npm test` all clean in the container.
- Live site at 360 px, 768 px and 1280 px widths; dark mode; a throttled-network pass for loading states.
- With `GEMINI_API_KEY` unset and with the geocode / OSRM / Open-Meteo hosts blocked in devtools: core flows unaffected; Magic add still works through the local parser; AI draft and suggestions are hidden; weather chips are absent.
- Extras on the live URL, each checked once on a phone: tour runs start to finish on a fresh demo trip; Magic add by typing and by voice fills the form and saves only after confirmation; AI draft adds selected stops and other members see them; Wrapped deck swipes and shares an image; map Spend mode matches the Summary's spend-by-stop numbers; weather chips show for dated stops; "Install app" installs and launches standalone, and airplane mode shows `/offline`; budget bar matches a hand calculation for one member.
- A Magic-add sentence naming a late joiner for an earlier date ("split with everyone" on Day 2) does not select them.
- A second user who is not a member cannot read a trip by URL or via the Supabase API (RLS check with a fresh anonymous session).
- `git grep -nE "(sb_secret|service_role|AIza|eyJhbGci)"` returns nothing before every push.

---

## 15. README outline (deliverable)

1. What it is + live URL + demo-trip button mention + 2-minute walkthrough.
2. Feature list mapped to the brief (must-haves), then **Extra features** as their own list, one line each with where to find it in the app: realtime sync + presence, demo trip, guided tour, Magic add (text / voice), AI route draft, AI stop suggestions, route map + travel estimates, spend on the map, weather per stop, per-person budget, UPI settle-up + mark paid, Trip Wrapped, installable PWA, activity log, placeholder members, conflict-safe editing. A short note on how the LLM is kept away from money maths.
3. Screenshots (route, add expense, balances, summary) at mobile width.
4. Tech stack and architecture diagram (browser ↔ Supabase RLS/RPC/Realtime, Vercel routes for Gemini and geocoding).
5. How the late-joiner / early-leaver rule works (section 5.1 condensed, with the Neha example).
6. How splitting, rounding and settlement work (5.2–5.4 condensed, with the demo numbers).
7. Concurrency and realtime approach.
8. Setup: prerequisites, env vars, applying migrations, running locally (with and without podman), deploying.
9. Libraries and boilerplate used (declaration required by the rules), AI tooling disclosure.
10. Known limitations: single active window per member, single currency per trip, estimates are approximate.

---

## 16. Out of scope

Multi-currency expenses, percentage / share-weighted splits, receipt scanning, offline writes, native push notifications, email invites, per-member multiple stay windows, itemised bills, exporting PDF/CSV.
