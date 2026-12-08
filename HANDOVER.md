# TripSplit — handover

Read this first. It tells you what exists, what has and has not been tested, and the exact steps left to get a working public deployment.

- **What this is:** a solo hackathon entry (GDG IIT Patna × Hack2Skill "TripSplit"). The brief is `TripSplit_PromptWarsPS_GDG.pdf`; the full specification the code was built from is `SPEC.md`; the user-facing documentation is `README.md`.
- **Deadline:** 8 Dec 2026, 18:00 IST. Deliverables: a live public URL, a public GitHub repo with README, and `.env.example`.
- **Scoring:** the must-haves (SPEC section 2 lists them with IDs), nine edge cases that evaluators test by hand on the live site (SPEC 14.2), and extras that only count if they work on the deployed site and are listed in the README.

## Current state

All code is written. **None of it has been run against a real Supabase project.** That is the main risk; expect to find and fix integration bugs in the first hour.

| Area | Status |
|---|---|
| `npx tsc --noEmit`, `npm run lint`, `npm run build` | Clean |
| `npm test` (money and trip logic, `src/lib/**`) | 87 tests pass, including the exact numbers from the brief and the demo trip |
| `supabase/migrations/0001–0004` | Applied cleanly to a local Postgres 17 with stubbed `auth` schema; 161 smoke assertions passed (RPCs, role checks, RLS, version conflicts, demo totals) |
| Built server | Serves every page, the manifest, the service worker and `/api/geocode` |
| Any screen with real data | **Not tested** |
| Supabase Auth (anonymous sign-in), Realtime, PostgREST error mapping | **Not tested** |
| Gemini routes | **Not tested** (no key was available) |
| Deployment | Not done |
| Git | No commits. The owner decides when and how to commit and push; ask before doing either |

## Steps to finish

### 1. Install and check the baseline

```bash
npm install
npm test && npm run lint && npm run build
```

Node 20.9 or newer. `scripts/n` and `scripts/db-push.sh` are podman wrappers from the original machine; ignore them if Node is installed normally.

`AGENTS.md` matters: this is Next.js 16.5, which differs from older versions. Read the relevant guide under `node_modules/next/dist/docs/` before changing framework-level code. `cacheComponents` is deliberately **off** in `next.config.ts`; every trip page is a client component that reads the route with `useParams()`.

### 2. Supabase project

1. Create a project (free tier).
2. Authentication → Sign In / Providers → enable **Anonymous sign-ins**. The whole app depends on this.
3. Apply `supabase/migrations/0001_schema.sql`, `0002_rls.sql`, `0003_rpc.sql`, `0004_demo.sql` **in that order** (SQL editor, `psql`, or a Supabase connector). `0001` is not re-runnable; the other three are.
4. Check that Realtime is on for the seven tables (`0001` adds them to the `supabase_realtime` publication): `trips, members, stops, expenses, expense_shares, settlement_payments, activity_log`.
5. Authentication → Rate Limits: raise the anonymous sign-in limit; evaluators will open many sessions from few IPs.

### 3. Environment

Copy `.env.example` to `.env.local`:

| Variable | Notes |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable key (the legacy anon key also works) |
| `GEMINI_API_KEY` | Google AI Studio free key. Optional; AI-only UI hides without it |
| `GEMINI_MODEL` | **Set this to a current free Flash model id.** The code falls back to `gemini-2.5-flash` then `gemini-flash-latest`, which may be out of date |
| `NEXT_PUBLIC_ENABLE_GOOGLE_AUTH` | Leave `false` unless the Google provider is configured in Supabase |

No service-role key is used anywhere, and none should be added.

### 4. Run and test locally

`npm run dev`, then work through this in two browser profiles (two separate anonymous users):

1. Home → **Try the demo trip**. Expect a trip with 5 stops, 4 people, 8 expenses, total ₹19,300. Balances: Aman +5,816.66, Riya −2,883.33, Karan −3,133.33, Neha +200.00. Settlement: Riya → Aman 2,683.33, Riya → Neha 200.00, Karan → Aman 3,133.33.
2. Create a new trip, copy the invite link, join from the second profile.
3. Run every row of **SPEC 14.2** (the nine edge cases) and the scenario in **SPEC 14.3**.
4. Confirm a change in one profile appears in the other without refreshing.

### 5. Deploy

1. Push to a public GitHub repo (with the owner's go-ahead).
2. Import it in Vercel; add the env vars from step 3.
3. Supabase → Authentication → URL Configuration: add the Vercel URL.
4. Repeat step 4 on the live URL at phone width.

### 6. Finish the README

- Replace the "Live app" placeholder with the URL.
- Add screenshots (route, add expense, balances, summary) at mobile width; the brief asks for them.
- Remove any extra feature from the list that does not work on the deployed site.

## Where things are

| Path | Contents |
|---|---|
| `src/lib/types.ts` | Row types shared by database, logic and UI (snake_case, mirror the tables) |
| `src/lib/api.ts` | Every Supabase read and RPC call. Start here when a call fails |
| `src/lib/errors.ts` | Maps SQLSTATEs `TS401/403/404/409/410/422` raised by the RPCs to messages |
| `src/lib/money/` | Eligibility, splitting, balances, settlement, analytics, budget. Pure and tested; the only place money is computed |
| `src/lib/trip/` | Dates, stop tagging, Magic-add parsing, Trip Wrapped stats |
| `src/components/trip/TripProvider.tsx` | Loads a trip, subscribes to Realtime, derives balances and transfers; `useTrip()` everywhere |
| `src/components/trip/TripShell.tsx` | Header, tabs, loading / error / not-a-member states |
| `src/components/expenses/ExpenseSheet.tsx` | Add / edit expense, Magic add, late-joiner UI, conflict handling |
| `src/app/trip/[tripId]/*/page.tsx` | The five tabs plus `wrapped` |
| `src/app/api/` | `geocode`, `suggest`, `parse-expense`, `draft-route`, `ai/status` |
| `src/lib/server/gemini.ts` | Shared Gemini call: token check, timeout, schema, zod validation |
| `supabase/migrations/` | Schema, RLS, RPCs, demo trip |

## Rules that must not be broken

- **Money is deterministic code only.** Gemini may fill form fields; shares, balances and settlement come from `src/lib/money/`. The brief disqualifies LLM-computed money.
- **All money is integer minor units.** No floats.
- **Writes go through RPCs** (role checks and validation live there). The only direct table write is a stop field update with an optimistic `version` check.
- **No secrets in the repo.** `.env*` is git-ignored except `.env.example`.

## Things most likely to need fixing

1. **RPC argument and return shapes.** `src/lib/api.ts` was written against a contract, not a live database. RPCs returning `bigint` may arrive as strings; `fetchTripBundle` converts the known money columns, but check return values of `save_expense` and `record_payment` if they are ever used directly. Arguments without SQL defaults must always be sent, even as `null` (`p_after_stop`, `p_expected_version` on `update_trip`).
2. **Realtime.** DELETE events may ignore the `trip_id` filter or arrive with only primary keys under RLS. A 20-second poll and refetch-on-focus already back this up (`TripProvider.tsx`); verify that deletes still show up promptly.
3. **UI components are shadcn on Base UI, not Radix.** There is no `asChild`; composition uses `render={<Link … />}` plus `nativeButton={false}`. Forms use native `<select>` and date inputs on purpose.
4. **Guided tour** (`DemoTour.tsx`) targets `data-tour="…"` attributes across tabs and keeps progress in `sessionStorage`. Check that it runs start to finish on a fresh demo trip, on both phone and desktop layouts.
5. **Stop edits by left members or on closed trips** return zero rows, which the UI currently reports as "removed by someone else". The buttons are hidden in those states, so this is cosmetic.
6. **Demo stop tags.** A new Day 3 expense in the demo prefills "Ajmer" (the later of two stops that day). The field is editable; the seeded expenses carry explicit tags.
7. **Map tiles and free APIs** (OSM tiles, Photon, Nominatim, OSRM, Open-Meteo) are called without keys. Each failure path hides the feature instead of breaking the page; confirm that with the hosts blocked in devtools.
8. **Trip Wrapped image sharing** uses `html-to-image`; test on a real phone.

## If time runs short

Drop in this order (SPEC section 13): presence avatars, Google sign-in, dark mode polish, the exact-minimum settlement search (keep the greedy pass), OSRM (keep straight-line estimates), voice input, Wrapped image sharing, AI stop ideas, weather. Nothing in the must-haves or the nine edge cases can be cut.
