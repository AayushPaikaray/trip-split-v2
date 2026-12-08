# TripSplit

**A collaborative group trip planner with multi-stop routes, shared expense tracking, and fair end-of-trip settlement.**

Built for the **GDG IIT Patna × Hack2Skill — TripSplit** challenge.

- **Live application:** https://tripsplit-v2.vercel.app
- **Source code:** https://github.com/AayushPaikaray/trip-split-v2
- **Quick demo:** Open the app and select **Try the demo trip**. It creates a private, pre-filled six-day Rajasthan trip with four people, five stops, eight expenses, and a late joiner.

## Chosen challenge vertical

**Collaborative group trip planning and expense settlement.**

The application addresses the challenge's central workflow: a group plans a route with multiple stops, collaborates as membership changes, records shared costs during the trip, and receives a fair settlement plan at the end.

## How it works

1. An admin creates a trip with its name, origin, destination, dates, and currency.
2. Members join through a share link or join code. Their join time is recorded.
3. The group builds and edits a shared multi-stop route, choosing a travel mode for each leg.
4. Members record expenses, choose who paid, and select participants or enter exact shares.
5. The app calculates balances deterministically as expenses are saved.
6. When the trip is closed, the summary shows spending analysis and a simplified set of payments.

Trip data is stored in Supabase. Row Level Security and database-side checks enforce access and important business rules. Supabase Realtime distributes updates, with periodic refetch as a fallback.

## Core requirements

| Challenge requirement | Implementation |
|---|---|
| Create trips with name, origin, destination, dates, and currency | Home → **Create a trip** |
| Invite others by link or join code | **Invite** button; link, six-character code, and QR |
| Join an ongoing trip; record join time | `/join/CODE`; People tab shows join date/time |
| Mark a member as left | People → member → **Mark as left** / set last day |
| Admin and Member roles | People tab; admin-only database actions |
| Shared data across users | Supabase Realtime, focus refetch, and 20-second fallback refetch |
| Multi-stop route | Add, remove, edit, and reorder stops; insert between existing stops |
| Travel mode for every leg | Car/cab, bus, train, flight, bike/two-wheeler, and walking |
| Stop details | Planned arrival/departure, stay duration, and notes |
| Expense tracking | Title, amount, category, date, payer, and selected participants |
| Equal and exact splits | Expense form supports both |
| Late joiner and early leaver rules | Eligibility windows; see details below |
| Fixed / pre-booked costs | Expense form supports a chosen participant list |
| Exact rounding | Integer minor-unit calculations; see details below |
| Live balances | Balances tab |
| End-of-trip analysis | Total and per-person spend, category and day-wise charts, paid vs. consumed, settlement |

## Extra features

The following features are implemented in the project; external-service-dependent features can be affected by provider availability and rate limits.

- **Demo trip and guided tour:** one-tap sample trip with an in-app walkthrough.
- **Magic Add:** type or speak a natural-language expense description; the parsed form is presented for review. A built-in parser is available without an AI key.
- **AI route drafting:** Gemini-based suggestions for intermediate stops and travel modes. **Current status: not verified working in production; route drafting has returned a generic failure during testing. Do not rely on this feature for the core trip workflow.**
- **AI stop ideas:** suggestions for places, local food, and tips.
- **Route map and travel estimates:** OpenStreetMap map; OSRM road routing and estimates for other modes.
- **Spend on the map:** associate expenses with stops and view spend by stop.
- **Weather per stop:** arrival-day forecast through Open-Meteo.
- **Per-person budget:** budget tracking with a live status indicator and late-joiner proration.
- **UPI settle-up:** payment link or QR and mark-as-paid flow.
- **Trip Wrapped:** shareable recap of trip spending and highlights.
- **Installable PWA:** add to home screen and offline fallback page.
- **Guest seats:** admin can add a person who can claim the seat later.
- **Conflict-aware editing:** stale-version checks surface conflicting edits instead of silently overwriting them.
- **Activity log, shareable summary, and dark mode.**

AI is not used to calculate money. Expense shares, balances, and settlement are computed by deterministic application/database logic.

## Late joiners and early leavers

Each member has an active window: an inclusive start date and optional inclusive last day. The join timestamp is also recorded separately.

- A member is eligible for an expense when its date falls within their active window.
- The expense form preselects eligible members.
- A regular member cannot include someone outside their active window. An admin can explicitly override this; the share is recorded as an admin inclusion.
- The same rule applies after a member's last day.
- Expense shares are snapshots and do not silently change if membership dates are edited later. The app identifies affected expenses and offers a re-split.
- Database validation checks eligibility when an expense is saved.

In the demo, Neha joins on Day 4: she shares the scooter rental on Day 4, but not the earlier hotel or dinner expenses.

## Splitting and rounding

Money is represented as whole minor units (paise), not floating-point values.

- **Equal split:** divide the total into integer shares; distribute remaining paise one at a time in join order. For example, ₹1,000 split three ways becomes ₹333.34, ₹333.33, and ₹333.33.
- **Exact split:** entered participant amounts must add up to the expense total. The form shows the remaining amount, and the database rejects a mismatch.
- **Payer included:** a person's net balance is amount paid minus their own consumption share, so they are not treated as owing themselves.

## Settlement logic

1. Calculate each member's net balance: amount paid minus amount consumed, adjusted for payments already recorded.
2. Circular debts cancel naturally when net balances are computed.
3. For up to 12 non-zero balances, a bitmask dynamic-programming approach finds the maximum number of zero-sum groups, minimizing the number of transfers.
4. Within each group, debtors pay creditors until all balances reach zero. Larger groups use a greedy settlement step.

The settlement result is deterministic. It is not generated by Gemini or any other LLM.

## Concurrency and data integrity

- Expense and trip-setting records use version checks. A stale save is rejected so the user can resolve the conflict.
- An expense and its shares are written transactionally.
- Stop ordering is updated in the database under a per-trip lock so concurrent insertions/reorders do not silently overwrite one another.
- Supabase Row Level Security restricts trip data to authorized trip members.

## Assumptions and design decisions

- A trip uses one base currency; multi-currency conversion is not supported.
- A member's active window is date-based and inclusive. The join timestamp is retained separately for audit/display.
- Expense participation is captured when the expense is created. Later membership changes do not silently rewrite historical shares.
- Admin overrides are explicit and recorded rather than silently changing eligibility.
- Exact split amounts must sum to the expense total; the system does not infer missing amounts.
- Road travel estimates use a routing service. For modes without a supported route profile, displayed duration is an estimate based on distance and typical speed, not a booking-grade timetable.
- AI suggestions are optional and non-authoritative. If Gemini or another external service is unavailable, core trip, expense, balance, and settlement workflows should remain usable.
- Offline mode is limited to the offline fallback experience; trip edits require a network connection.
- One active window per member is supported. A member who leaves and later rejoins cannot currently express multiple separate active periods in one trip.

## Screenshots

Screenshots should show the actual deployed application, not mockups. No screenshot files are currently committed in this repository. Add current captures under `docs/screenshots/` and embed them here before final submission. Recommended captures:

1. Trip overview and multi-stop route.
2. People tab showing a late joiner.
3. Expense form showing equal/exact split.
4. Balances and final settlement summary.
5. Mobile layout.

## Technology stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 16 App Router, TypeScript, Tailwind CSS 4, shadcn/ui (Base UI) |
| Data and state | TanStack Query |
| Backend | Supabase Postgres, Row Level Security, RPC, Anonymous Auth, Realtime |
| AI | Gemini API through server-side Next.js routes |
| Charts and maps | Recharts, React Leaflet, OpenStreetMap |
| Routing and geocoding | OSRM, Photon / Nominatim |
| Weather | Open-Meteo |
| Hosting | Vercel |
| Tests | Vitest |

### Architecture

```text
Browser (Next.js client)
  ├─ reads/writes ────────► Supabase Postgres (RLS)
  ├─ database operations ─► Postgres RPC functions
  ├─ live updates ◄──────── Supabase Realtime
  └─ Next.js API routes ───► Gemini / geocoding / routing services
```

## Local setup

### Prerequisites

- Node.js 20.9 or newer
- A Supabase project

### 1. Clone and install

```bash
git clone https://github.com/AayushPaikaray/trip-split-v2.git
cd trip-split-v2
npm install
```

### 2. Configure Supabase

Create a Supabase project and enable **Anonymous sign-ins** under Authentication → Sign In / Providers.

Copy `.env.example` to `.env.local` and provide the required values.

### 3. Apply database migrations

Apply the four SQL files in `supabase/migrations/` in numerical order using the Supabase SQL editor, or use `scripts/db-push.sh` with `SUPABASE_DB_URL` and Podman.

### 4. Run locally

```bash
npm run dev
npm test
```

Open http://localhost:3000.

## Environment variables

| Variable | Required | Purpose |
|---|---:|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Yes | Supabase publishable key; database access is controlled by RLS |
| `NEXT_PUBLIC_ENABLE_GOOGLE_AUTH` | No | Shows Google sign-in when the Google provider is configured in Supabase |
| `GEMINI_API_KEY` | No | Enables Gemini-backed route drafts, stop ideas, and AI Magic Add |
| `GEMINI_MODEL` | No | Optional Gemini model override |
| `SUPABASE_DB_URL` | Local migration only | Used by `scripts/db-push.sh`; do not expose or configure as a public client variable |

Never commit API keys or service-role secrets. Gemini calls are made server-side; do not expose the key through a `NEXT_PUBLIC_` variable.

## Testing

The repository includes **87 Vitest unit tests** for money and trip logic, as documented by the project. Run:

```bash
npm test
```

The test count is not a substitute for an end-to-end test of the deployed application. Before submission, manually verify:

- A late joiner is excluded from earlier expenses by default.
- A member marked as left is excluded from later expenses.
- Equal split rounding sums exactly to the original total.
- Exact split rejects a mismatch.
- A payer included in the split is not shown as owing themselves.
- Circular debts are simplified.
- A second user sees trip edits and expense changes.
- Concurrent edits surface a conflict rather than silently losing data.
- Adding a stop between two existing stops preserves route order.
- Changing a leg's travel mode persists and is visible to other members.
- Core expense and settlement flows still work when Gemini is unavailable.

**Known verification gap:** AI route drafting has failed in a recent production test and is not marked as verified. The deployed demo trip and basic application loading have been observed working; that does not certify every workflow above.

## Project structure

```text
src/app/                 pages and API routes
src/components/          UI by area (route, expenses, balances, members, summary, wrapped, trip)
src/lib/money/           splitting, eligibility, balances, settlement, analytics, budget (+ tests)
src/lib/trip/            dates, stop tagging, Magic Add parsing, Trip Wrapped stats (+ tests)
src/lib/geo/             distance and time estimates, weather
supabase/migrations/     schema, RLS, RPC functions, demo trip
SPEC.md                  product and technical specification
```

## Libraries and tooling

Next.js, React, Tailwind CSS, shadcn/ui, Base UI, lucide-react, TanStack Query, Supabase JS, Zod, Recharts, Leaflet / React Leaflet, dnd-kit, qrcode.react, driver.js, html-to-image, date-fns, sonner, next-themes, and Vitest. Scaffolded with `create-next-app` and the shadcn CLI.

Built during the event window with AI assistance (Claude Code) for specification and code. Open-source libraries and boilerplate are used as declared tooling.

## Known limitations

- One active window per member; multiple separate join/leave periods are not modeled.
- One currency per trip; no currency conversion.
- Travel times are estimates, not live timetables.
- Offline edits are not supported.
- AI route drafting is currently not verified in production.
