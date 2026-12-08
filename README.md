# TripSplit

A collaborative group trip planner: plan a multi-stop route together, track shared expenses as you go, and settle up at the end with the fewest possible payments.

Built solo for the GDG IIT Patna × Hack2Skill "TripSplit" problem statement.

- **Live app:** _added after deployment_
- **Try it in 10 seconds:** open the app and tap **Try the demo trip**. You get a private copy of a six-day Rajasthan trip (4 people, 5 stops, 8 expenses, one late joiner) with a guided tour.

## What it does

### Core requirements

| Requirement | Where in the app |
|---|---|
| Create a trip (name, origin, destination, dates, base currency) | Home → **Create a trip** |
| Invite by link or join code | **Invite** button in the header, People tab (link, 6-character code, QR) |
| Join an ongoing trip at any time; join date and time recorded | `/join/CODE` → enter a name. People tab shows "joined 4 Dec, 6:12 pm" |
| Mark someone as left so they aren't charged later | People → person → **Mark as left** (or set a last day) |
| Admin and Member roles | People tab; role chips; admin-only actions enforced in the database |
| Everyone sees the same data, live | Supabase Realtime, plus refetch on focus and every 20 s as a fallback |
| Multi-stop route, add / remove / edit / reorder, insert mid-route | Route tab: drag handle or arrows, "+" between any two stops |
| Travel mode per leg (car/cab, bus, train, flight, bike, walk) | Tap the chip between two stops |
| Arrival, departure, length of stay, notes per stop | Tap a stop |
| Expenses with title, amount, category, date, payer, participants | **+ Expense** on every tab |
| Equal split and exact amounts | Split toggle in the expense form |
| Late joiner / early leaver rule, with admin override | See [How the late-joiner rule works](#how-the-late-joiner-rule-works) |
| Fixed / pre-booked costs with a chosen list of payers | "Fixed or pre-booked cost" switch in the expense form |
| Rounding that always adds up | See [Splitting and rounding](#splitting-and-rounding) |
| Live balances | Balances tab |
| End-of-trip analysis: totals, per person, category chart, day-wise trend, paid vs consumed, minimised settlement | Summary tab (final once the admin closes the trip) |

### Extra features

- **Realtime sync and presence**: changes appear on every device without refreshing; avatars show who is online.
- **Demo trip + guided tour**: one tap creates a pre-filled trip and walks through the main flow ("?" in the header replays it).
- **Magic add**: type or speak "Riya paid 2400 for dinner, split with everyone" and the expense form fills itself in for review. Works without an AI key through a built-in parser.
- **AI route draft**: describe the trip and get suggested intermediate stops with travel modes; pick which to add.
- **AI stop ideas**: places to visit, local food and tips per stop, shared with the group.
- **Route map and travel estimates**: OpenStreetMap map of the route; distance and time for every leg.
- **Spend on the map**: every expense is tagged with the stop the group was at; see spend per stop on the map, the timeline and the summary.
- **Weather per stop**: forecast for the arrival day.
- **Per-person budget**: optional budget with a live "on track / projected to go over / over" bar, prorated for late joiners.
- **UPI settle-up and mark paid**: pay a settlement by UPI link or QR, mark it paid, and balances update for everyone.
- **Trip Wrapped**: a swipeable, shareable recap (total, distance, biggest day, top category, who paid most, payments needed).
- **Installable PWA**: add to the home screen; a friendly offline page.
- **People without the app**: the admin can add a person by name; they can claim that seat later from the invite link.
- **Conflict-safe editing**: if two people edit the same thing, the second sees both versions and chooses; nothing is silently overwritten.
- **Activity log**, **share summary to chat**, **dark mode**.

**AI never touches the money.** Gemini only proposes text (stops, tips, form fields). Amounts typed by the user are parsed by the app, and every share, balance and settlement is computed by the deterministic code in `src/lib/money/`.

## Tech stack

| Layer | Choice |
|---|---|
| Frontend | Next.js 16 (App Router, TypeScript), Tailwind CSS 4, shadcn/ui (Base UI), TanStack Query, Recharts, React Leaflet, dnd-kit |
| Backend | Supabase: Postgres with Row Level Security, RPC functions, anonymous Auth, Realtime |
| AI | Gemini API (free tier) through three server routes |
| Free services | OpenStreetMap tiles, Photon / Nominatim geocoding, OSRM routing, Open-Meteo weather |
| Hosting | Vercel |
| Tests | Vitest (87 unit tests on the money and trip logic) |

```
Browser (Next.js client)
  ├─ reads  ──────────────► Supabase Postgres (RLS: members of the trip only)
  ├─ writes ──────────────► Postgres RPC functions (role checks, validation, atomic)
  ├─ live updates ◄──────── Supabase Realtime (one channel per trip)
  └─ /api/suggest, /api/parse-expense, /api/draft-route, /api/geocode
                           (Next.js routes on Vercel → Gemini / geocoders)
```

## How the late-joiner rule works

Every member has an **active window**: an "on trip from" date and an optional "last day" (both inclusive). The join timestamp is recorded separately and never changes.

- A member is **eligible** for an expense when the expense date falls inside their window.
- The expense form preselects only eligible members. Someone who joins on Day 4 is not offered for a Day 2 dinner, and is not charged for it.
- A regular member cannot add an ineligible person. The **admin** can, explicitly; that share is stored with an "Included by admin" flag and shown with a badge.
- The same rule covers people who leave early: after their last day they are no longer included by default.
- Shares are a snapshot taken when an expense is saved; they never change behind anyone's back. If the admin later changes someone's dates, the app lists the expenses that now fall outside the window and offers to remove the person and re-split them.
- The database re-checks eligibility on every save, so the rule cannot be bypassed from a modified client.

In the demo trip, Neha joins on Day 4: she shares the scooter rental (Day 4) but not the Jaipur hotel or the Day 2 dinner.

## Splitting and rounding

All money is stored and calculated as whole minor units (paise). No floating point.

- **Equal split:** each person gets `floor(amount / n)`; the leftover paise are handed out one each, in join order. ₹1,000 between three people is 333.34 + 333.33 + 333.33.
- **Exact split:** the entered amounts must add up to the total; the form shows how much is left to assign and the database rejects a mismatch.
- **Payer in the split:** a balance is `paid − own shares`, so a payer's own share is never counted as owed to themselves.

## Settlement (debt simplification)

1. Compute each person's net balance (paid − consumed, adjusted for payments already recorded). Circular debts cancel out here.
2. For groups of up to 12 people with a non-zero balance, a bitmask dynamic programme finds the largest number of sub-groups whose balances sum to zero. That gives the true minimum number of payments (people − groups).
3. Inside each group, the biggest debtor pays the biggest creditor until everyone is at zero. Larger groups use this greedy step directly (at most n − 1 payments).

The result is deterministic. For the demo trip: Riya → Aman ₹2,683.33, Riya → Neha ₹200.00, Karan → Aman ₹3,133.33.

## Concurrency

- Expenses and trip settings carry a version number. A save with a stale version is rejected and the user chooses between "theirs" and "mine".
- An expense and its shares are written in one transaction, so nobody can see a half-saved split.
- Stop order uses fractional positions computed in the database under a per-trip lock, so two people inserting or reordering at the same moment both succeed and everyone converges on the same order.

## Run it locally

Prerequisites: Node.js 20.9+ (or use the container wrapper below) and a free Supabase project.

1. **Supabase:** create a project. In Authentication → Sign In / Providers, enable **Anonymous sign-ins**.
2. **Environment:** `cp .env.example .env.local` and fill in the values (see below).
3. **Database:** apply the four files in `supabase/migrations/` in order, either by pasting each into the Supabase SQL editor or with `./scripts/db-push.sh` (needs `SUPABASE_DB_URL` and podman).
4. **Install and run:**

   ```bash
   npm install
   npm run dev        # http://localhost:3000
   npm test           # unit tests
   ```

   Without Node on the host, the same commands run in a container through the wrapper:

   ```bash
   ./scripts/n npm install
   N_PORT=3000 ./scripts/n npm run dev -- -H 0.0.0.0   # http://127.0.0.1:3000
   ./scripts/n npm test
   ```

### Environment variables

| Variable | Needed | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | yes | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | yes | Supabase publishable (anon) key; safe in the browser, access is controlled by RLS |
| `NEXT_PUBLIC_ENABLE_GOOGLE_AUTH` | no | `true` shows "Continue with Google" (requires the Google provider in Supabase) |
| `GEMINI_API_KEY` | no | Enables AI route drafts, stop ideas and AI-backed Magic add. The app works fully without it |
| `GEMINI_MODEL` | no | Override the Gemini model id |
| `SUPABASE_DB_URL` | local only | Used by `scripts/db-push.sh`; never set this on the host |

No service-role key is used anywhere. No keys are committed.

### Deploy

Import the repository in Vercel, add the environment variables above (not `SUPABASE_DB_URL`), deploy, then add the Vercel URL under Supabase → Authentication → URL Configuration.

## Project layout

```
src/app/                 pages and API routes
src/components/          UI by area (route, expenses, balances, members, summary, wrapped, trip)
src/lib/money/           splitting, eligibility, balances, settlement, analytics, budget (+ tests)
src/lib/trip/            dates, stop tagging, Magic-add parsing, Trip Wrapped stats (+ tests)
src/lib/geo/             distance and time estimates, weather
supabase/migrations/     schema, RLS, RPC functions, demo trip
SPEC.md                  the full product and technical specification this was built from
```

## Libraries, services and tooling used

Next.js, React, Tailwind CSS, shadcn/ui, Base UI, lucide-react, TanStack Query, Supabase JS, zod, Recharts, Leaflet and React Leaflet, dnd-kit, qrcode.react, driver.js, html-to-image, date-fns, sonner, next-themes, Vitest. Scaffolded with `create-next-app` and the shadcn CLI.

Built during the event window with AI assistance (Claude Code) for the specification and code.

## Known limitations

- One active window per member: someone who leaves and comes back is treated as present for the gap unless deselected on those expenses.
- One currency per trip.
- Travel times are estimates (road legs use OSRM; train, flight and walking use straight-line distance and typical speeds).
- Viewing a trip needs a connection; there are no offline edits.
