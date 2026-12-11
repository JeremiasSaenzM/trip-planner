# Trip Planner — App

A personal web app (phone and desktop) for planning my trips abroad -- right now, international choir competitions my choir's director has us attending. Budget, savings, payments, deadlines, event candidates, and later flights and itinerary. One user: me.

It is the frontend for an existing planning system that currently lives as Markdown files in a claude.ai Project. **Until Phase 6 is done, those Project files remain the source of truth.** This app must never become a second, drifting copy of the truth.

## How I want to work

I'm a developer in the making. This project is for learning and for my portfolio.

- Write the code yourself. I learn by reading it: after each step, give a short explanation of what you did and why, especially for new concepts (React server components, SQL, RLS, migrations, testing). Don't offer exercises; I'll ask if I want to write something myself.
- Work in small steps. Propose a plan before larger changes, and wait for my OK.
- One focused commit per meaningful step, with a clear message (Conventional Commits: `feat:`, `fix:`, `chore:`, `docs:`, `test:`).
- PRs are merged with **rebase and merge**, not squash, so every commit lands on `main` individually. Each commit should build and pass tests on its own where practical. Fold CI or review fixes into the commit they belong to before merging (`git commit --fixup`, `git rebase --autosquash`, `git push --force-with-lease`) rather than adding "fix CI" commits.
- Don't add libraries without saying why.
- Never add Co-Authored-By or 'Generated with Claude Code' lines to commits or pull requests.
- This project is worked on from two machines (a Windows PC and a Mac). Always git pull on main before starting, and push or open a PR before switching machines. Never leave uncommitted work on one machine.
- At the start of a working session, check main's CI status (`gh run list --branch main --limit 3` or equivalent) before starting anything else, and tell me if it's red. A push-triggered run can fail after a PR merged clean (the PR tested the branch, not the merged result), and nothing else surfaces that -- catching it here beats it sitting unnoticed until the next PR runs into it.

## Stack

- Next.js (App Router) + TypeScript (strict) + Tailwind CSS, deployed on Vercel (Hobby, free)
- Supabase: Postgres, Auth, Row Level Security (free plan)
- Charts: Recharts. Validation: Zod. Tests: Vitest. CI: GitHub Actions
- Supabase CLI for migrations (`supabase/migrations/`)
- Local Docker isn't available on the dev machine, so `supabase start` / `supabase test db` (pgTAP, in `supabase/tests/database/`) can't run locally. They run in GitHub Actions (`.github/workflows/db-tests.yml`) on every push and pull request instead.
- Typechecking needs `npx next typegen` run once first (generates the `PageProps<"/...">`/`LayoutProps<"/...">` route types) before `npx tsc --noEmit` — it needs no env vars, so never reach for a dummy `.env.local` just to typecheck. CI runs both as the `typecheck` job in `.github/workflows/unit-tests.yml`.
- Later: Supabase MCP server for Claude, scoped to this project, read-only by default
- No paid services. No Claude API unless I explicitly decide to add it.

## Privacy and security (non-negotiable)

- My real financial data and personal details NEVER go into the repo. Real data lives only in Supabase.
- The repo seeds the database with **fake demo data** only (`supabase/seed.sql`).
- Secrets only in `.env.local` (gitignored). Never commit keys. Only the Supabase publishable key (`sb_publishable_…`, formerly anon) may reach the browser; the secret key (`sb_secret_…`, formerly service-role) never does.
- Never read, print, or reuse credentials from credential stores, keychains, environment files, or tokens (e.g. `git credential fill`, OS keychains, `.netrc`). If something needs authentication, stop and ask me to log in myself.
- Never create or modify `.env.local` without asking me first — it may hold real values. If a one-off task (e.g. a test build) needs env vars, use a separate, clearly-named file or inline/exported env vars instead, and clean them up afterward.
- Every table has RLS enabled. Policy: only my authenticated user can read or write.
- Every migration that creates a table includes its grants in that same migration: `revoke all on <table> from anon, authenticated, service_role;`, then grant exactly what it needs (plan data: `select, insert, update, delete` to `authenticated, service_role`; an append-only table like `change_log`: `select` only). Never grant anything to `anon`. Add the table to `supabase/tests/database/0150_table_grants.test.sql`, which fails CI for any table without its grants.
- Free Supabase has no automatic backups: provide an "export my data" feature early.
- The export is the only backup, so it carries every column of every table. `0330_export_coverage` pins the full list of tables and columns to the schema, and `export-coverage.test.ts` checks the export carries each one, so a new table or column fails CI until it's in the export (`EXPORTED_TABLES` in `src/lib/data/build-export.ts`) or `COLUMNS_NOT_EXPORTED` says why not.
- **Every read of a whole table pages until it holds as many rows as the database says the table has.** The database's web API (PostgREST) returns at most 1,000 rows per request (the project's `max_rows`) and raises nothing when it stops there: a plain `select("*")` on a bigger table returns the first 1,000 and looks complete. `change_log` had 823 rows in December 2026 and only grows, so an unpaged export would have started dropping my audit history from row 1,001 -- silently, in the only backup. Every getter goes through `selectAll()` (`real.ts`): it asks for the exact row count, reads page after page ordered by id until it holds that many, and throws if a page comes back empty first. Never read a whole table any other way; a read of one row (`.single()`) or an RPC returning one row isn't affected.

## Demo mode

A second Supabase project for previews isn't possible (free-tier project limit), so Vercel Preview deployments instead run the app against typed fixture data baked into the code, not a real database.

- `DEMO_MODE` is a server-only env var (never `NEXT_PUBLIC_`), set on Vercel scoped to Preview deployments only. `src/lib/demo-mode.ts`'s `isDemoMode()` is the only thing that reads it.
- `assertDemoModeIsSafe()` (called once from `src/instrumentation.ts`, at server startup) throws if `DEMO_MODE` is set while `VERCEL_ENV === 'production'`, so a scoping mistake crashes the server instead of serving fake data to a real visitor.
- `src/lib/data/` is the one data-access layer, with two implementations (`real.ts`, Supabase; `demo.ts`, fixtures from `fixtures.ts`) behind a shared `DataSource` type (`src/lib/data/types.ts`). Pages and components only import `src/lib/data/index.ts`'s `dataSource`, and never know which implementation answered.
- Demo fixtures go through the exact same `src/lib/domain/` functions real data would — no demo-specific branching in domain code.
- **Every write function `src/lib/data` gains (Phase 5 — recording savings, marking a payment paid, editing a budget line, ...) must call `assertWritesAllowed()` (`src/lib/demo-mode.ts`) as its first line, so it throws in demo mode.** Phase 5 forms must never write while `DEMO_MODE` is on.
- A visible "Demo data — not real" banner (`src/app/demo-banner.tsx`) shows on every page while `DEMO_MODE` is on.
- Previews still use my real Supabase login (magic link); demo mode only swaps out the dashboard data, not auth.

## Deploying a migration

Any PR with a migration: after merge, run `supabase db push --dry-run`, show the list, wait for OK, push without `--include-seed`, then verify read-only.

## Domain rules the app must enforce

These come from the planning system. Encode them in the schema and in tested functions in `src/lib/domain/`, not just in UI text.

**Form defaults.** A form default may pre-fill something structural or unambiguous, but never a fact about the world. Where the schema offers an "unknown" or unestablished value, that is the default; otherwise the field starts empty and must be chosen.

**Refuse only what cannot be true; warn about what is probably wrong.** The database refuses a write only when it would make the record false: a date before the event it records, a change with no reason, an audit trail that doesn't match what happened. Anything merely unlikely is a warning that tells and never stops. Plans are guesses about the future and they change; the past and the audit trail are the only things worth refusing over. Optional data never gains power: filling in a field must never make a row harder to change or delete than leaving it empty -- if a field would, the field is wrong, not the action.

**A required pointer may refuse; an optional one must unlink.** Deleting a parent that a required (NOT NULL) pointer depends on would leave a row that cannot exist, so refusing is right -- or, for money, naming the rows and offering to delete them together. Deleting one that only an optional pointer references leaves a perfectly valid row, so the pointer is cleared (`ON DELETE SET NULL`), the delete form says so, and change_log records it with its own reason. So: `payments.budget_line_id` is required (offered by name); `stays.location_id` and movements' two locations are required (a location's delete refuses, naming each stay and movement using it, with its trip and scenario -- `delete_location()`); everything that belongs to a scenario is required too (the plain `delete_scenario()` refuses once, naming every budget line, payment, flight option, stay, movement and activity in the way, grouped by kind with the page each is managed on; `delete_scenario_cascade()` is the other answer); `stays.budget_line_id`, `movements.budget_line_id`, `activities.budget_line_id`, `activities.location_id`, `open_items.related_budget_line_id` and `open_items.related_payment_id` are optional (they unlink). Deleting a stay, movement or activity itself is never blocked.

**Information states.** Every amount, date, or fact carries one: `confirmed`, `estimate`, `assumption`, `decision`, `pending`, `historical`, `conflicting`. Values never change state silently. A `confirmed` value requires a source.

**Sources.** A source has provider, tier (1 official, 2 operational/booking engine, 3 aggregator, 4 secondary, 5 community, 6 model estimate), URL, observation date, and applicable period. Never invent sources. Nothing is observed in the future: a source's, a fare's and an accommodation rate's observation date, and an observed FX rate's date, are never after today (UTC); a planning FX rate is an assumption and may be dated ahead.

**Settled payments are confirmed by their recording.** A source answers where a figure came from in the world -- provider, tier, URL, observation date. It is a research artifact. Money leaving my account is not research, and forcing it into the sources table would mean inventing a source row, which is what the rule exists to prevent. A settled payment's evidence is the recording itself: my statement that I paid it, with its date, amount and reason, stored durably in change_log. Two kinds of evidence, not one kind with a loophole. In the schema: `payments_confirmed_needs_source` holds unless the payment is `paid` with a `paid_on`. Settling sets the amount to `confirmed`; adding the date paid to an already settled payment does the same. A settled payment's information state can't change afterwards (a source can still be attached), and one confirmed by its recording alone can't leave `paid`.

**Correcting a mistyped settlement** (e.g. 250,000 recorded instead of 25,000), all from the screen; every step asks for a reason and is kept in change_log:
1. Budget lines → the line → **Reopen** (only if "this finishes the line" was ticked).
2. Payments → the payment, under Paid → **Delete**. (Deleting is allowed on a closed line too, so steps 1 and 2 can go in either order.)
3. Add a payment on that line again (it's back in the picker once reopened), with its share.
4. **Record payment** on it with the right amount and the real date paid; tick "settles", and "this also finishes its budget line" if it does.

There is no un-settle and no way to edit a settled amount in place: delete and re-record is the correction. If the line was auto-created by the payment ("Create a new budget line for this payment"), deleting its only payment deletes the line too; step 3 then creates a fresh one.

**Deleting a budget line with payments** is offered, not refused: the form names each payment (amount and state) and asks, with neither answer chosen, whether to delete them with the line. Yes deletes the payments and the line in one transaction (`delete_budget_line(id, with_payments, reason)`); each payment's change_log entry carries the reason plus "(deleted together with its budget line "…")". No deletes nothing. A payment is never deleted without being named. Stays, movements and open items that point at the line are named on the same form and unlinked without asking ("2 stays and 1 movement point at this line. They're kept and lose the link to it"); each unlink is logged with the reason plus "(link removed: budget line "…" was deleted)".

**One hook per parent, called by every path that deletes it.** `before_payment_delete(id, reason)` is called by `delete_payment()`, `delete_budget_line()` and `delete_scenario_cascade()` before any payment goes; `before_budget_line_delete(id, reason)` by `delete_budget_line()`, `delete_payment()` (its auto-created line) and `delete_scenario_cascade()` before any line goes. Today they only unlink optional pointers. **If a reason to refuse deleting a payment or a line ever appears, it goes in that hook** -- never in one of the delete functions -- so every path asks the same question. `0310_optional_pointers_unlink` fails CI for any function that deletes payments or budget lines without calling its hook.

**Activities** (what I do, and when) are a **leaf**: nothing in the schema points at one (`0320_activities` fails CI the day a foreign key does), so deleting one is a single action that touches nothing else. Only the scenario and the name are required. The date, when in the day (morning / afternoon / evening), the exact time, the place, the budget line and the booking reference are all optional and independent: an undated activity is "not placed yet" -- its own group, never a warning -- and an empty time is never reported. Nothing compares the exact time with the part of day; the time is a note, read only to sort within a group. Every check about an activity is a warning, never a block: one that contradicts where I'm sleeping may mean the stay is wrong. Scenario Overview lays them out day by day over the resolved travel window (`buildDayPlan()`), beside the night-by-night strip, with "not placed yet" and "outside the travel window" as their own groups. There are three warnings: an activity in a place the stays and movements don't put me that day (the stay that night, the one the night before, both ends of a movement that day -- silent when nothing places me anywhere); one dated outside the travel window; and the activities with no budget line, listed together in one line, since free things are real. The only refusals are the ones every row has: a blank name, a change with no reason, a budget line from another scenario, confirmed with no source. Update and delete take a reason (`update_activity()`, `delete_activity()`); create doesn't (`create_activity()`), the same as a stay or a movement: creating something new destroys no information, while changing or removing something that existed is where the audit log earns its keep -- and activities are for quick capture. The scenario pointer is required, so `delete_scenario()` refuses while a scenario has activities; `delete_scenario_cascade()` takes them.

Known gap: **stays and movements don't enforce "a `confirmed` value requires a source".** Their `source_id` exists but nothing checks it (activities, budget lines and payments do). That's a gap in them, not a standard: new tables enforce the rule.

Known gap: **a trip can't be removed.** There's no `delete_trip()` and nothing in the app to do it; deleting a trip row directly fails once any of its lines has payments.

**Hard constraints (apply before cost):**
1. No itinerary may stop in the United States or Canada (connections, technical/refueling stops, same-flight-number stops; US territories such as Puerto Rico count as US). Overflight is fine. Every other country is acceptable; their transit requirements are not evaluated.
2. Be at the destination (landing plus onward travel) before the first official event day begins, and depart only after the final official event day has ended. Activities inside the event are irrelevant to this check.
3. The fare must allow my baggage: one checked suitcase, ~23 kg.

**Descriptive only, never ranking or scoring criteria:** flight duration, number of connections, which cities/airports a route connects through, other countries' transit requirements.

**Costs.**
- Effective Flight Cost = fare + required baggage + mandatory fees.
- Total Itinerary Cost = Effective Flight Cost + unavoidable route-caused costs (ground transport, forced extra nights).
- Total trip cost = all budget categories. Each expense belongs to exactly one category, counted once:
  A Event fees · B International transport · C Accommodation · D Local/intercity transport · E Food · F Activities · G Connectivity · H Insurance · I Pre-trip · J Contingency.
- Every budget line has Minimum / Target / Conservative values. Target is the planning reference; Conservative is the financial-safety test.
- Keep the original currency of every expense. Base currency is USD. Conversions record the rate and its date.
- Money already paid converts at the observed rate, else the best rate on record (`convertPaidToUsd()`): a real expense is never left out of a total for want of a rate. A total that used a planning rate this way carries a `*` and a note naming the payment, its own amount and the rate used. Only a currency with no rate at all is reported missing. Planned figures get no fallback: a missing conservative rate is never replaced by the base one.

**Savings.** The app tells me the **required** monthly saving (target and conservative): remaining amount ÷ the income dates left before the deadline (`incomeDatesBetween()`: whole paydays after today, up to and including the deadline — never fractional months), per deadline. It never asks for or plans around my "savings capacity". If I record money already set aside, it recalculates what's left.

**Money set aside** is savings recorded minus only what was paid out of them (`payments.paid_from_savings`), never negative. Only I know where a payment's money came from, so each recording says so -- per instalment, from savings or from elsewhere. A payment from elsewhere never touches money set aside: it was never in the pot, and settling or closing already took it out of what's owed, so deducting it would ask for it to be saved again. The form doesn't ask when there's no money set aside to draw from (the answer can only be "elsewhere"), and `record_payment` refuses "from savings" while the trip has no savings recorded. More paid from savings than recorded is said on the card ("record the savings it came from"), never shown as a negative balance.

**Departure rule (savings deadlines).** Every payment must be saved for by the day I leave, because money spent during the trip can't be saved from income earned during the trip.
- "The day I leave" is the resolved travel window's own `departure_date` (`resolveTravelWindow()`: a scenario's own window when it has set one, otherwise the trip's), otherwise the event's first official day (`resolveDepartureDate()`).
- A payment due after departure (a hotel paid at the property, local transport bought on arrival) is moved to the departure date.
- A payment with no due date, and the part of a budget line no payment covers yet, are assumed due at departure: the latest date they could still be saved by. One exception in what's *said*, not computed: a payment with no date whose timing is "paid during the trip" isn't an assumption -- money spent on the trip is saved for by departure by rule -- so the pot list says "spent during the trip, saved for by departure" for it, and "no date yet, assumed due at departure" only for the rest (`obligationTiming()`'s `during_trip` vs `undated`). The Payments page lists it under "Due during the trip". The timing value never moves a figure; `savings-pipeline.test.ts` checks the figures are identical either way.
- Moving is never silent: every savings pot lists its payments with their own amount, currency and real due date, and says which were moved or undated (`buildDeadlinePots()`). A line's uncovered remainder says whether it has no payment at all or payments that don't cover all of it, and is left out entirely where it's $0 at the selected basis.
- **Income rule**, applied after the departure rule: money can only be saved from income that has already arrived. Each obligation's saving deadline is the last income date on or before the day it's owed (`lastIncomeDateOnOrBefore()`), at the traveller's income cadence (`TRAVELLER_INCOME_CADENCE` in `src/lib/domain/income-cadence.ts`, month end — the one place it's set). A payment owed 1 or 2 July is saved for by 30 June, in the same pot. Like the departure rule it never changes a payment's own due date (`originalDueDate`); it moves only where the plan saves for it (`owedDate` → `dueDate` on each obligation), and every pot it moved something into says so (`potIncomeNote()`).
- A deadline already past (owed before this month's income arrives) is paid from money already set aside. It's shown in red only when that money doesn't cover it; otherwise it's stated neutrally.
- A payment is a fixed figure — the same at Minimum, Target and Conservative — only once it's `committed` or `paid`, or its amount's `information_state` is `confirmed` (`paymentAmountIsFixed()`). Until then it's a placeholder and moves with its budget line's own min/target/conservative, due on the payment's own date. Recording a real booking, or confirming the amount, is what stops it moving.
- Storage follows the same line: a placeholder stores `share` (fraction of its line, 1 = all of it), never an amount; a fixed payment stores `total_amount` (`payments_share_only_while_placeholder`). A placeholder's amount at a basis is the line's figure × share (`paymentAmountsByBasis()`), so it can't go stale. Moving between the two always takes the figure from the traveller (booked amount, or share), never derives one from the other.
- `paid` is reached only by recording a payment that settles it (`record_payment(p_settles => true)`): it freezes at what was actually paid, not at what it was storing. A part-payment only adds to `paid_amount`; done is never inferred. Every recording says when the money actually moved (`paid_on`, never in the future; the latest such day for a payment, the settling day once settled). Each instalment's amount and day live in change_log, one row per recording -- no separate table. A date nobody recorded stays empty and says so; it is never filled in from when it was typed.
- A line is closed when the traveller gives the day it was finished (`budget_lines.closed_on`, `lineIsClosed()`) -- its own field, never its information state: being finished and being well-evidenced are separate facts, and closing never touches a line's state or source. Closing is only ever explicit: `close_budget_line()`, or settling the line's last unsettled payment with "this finishes the line" ticked (closes on that payment's latest date paid); a line can't close in the future, nor before the last day money was paid for it, nor while a paid payment on it has no date (`budget_lines_closed_on_consistent`), and a payment's date paid can't move past its line's closing day (`payments_paid_on_within_closed_line`) -- every path, direct writes included; `reopen_budget_line()` is its own action; the import format can't close a line. A closed line has no obligation at any basis, not its payments, not its uncovered remainder. Its three figures stay stored as the record of what was planned, but stop feeding the trip cost range: there it counts at what it actually cost at all three bases (`calculateLineActualCost()`, `convertPaidToUsd()`), so the range narrows as real prices replace guesses. Actual cost is computed from its payments, never stored. A closed line takes no new money (`payments_refuse_on_closed_line`): new money is a new expense, so a new line. Never close a line automatically because its payments are paid.
- The headline figure, the schedule, both savings charts and the pot list are all built from the same obligations (`buildObligations()`), so they can't disagree about what's in the plan. `savings-pipeline.test.ts` fails if they do.

**Payment timing matters as much as cost.** Track for each obligation: total, paid now, due later, due date, cancellation deadline, timing type (paid now, due on date, pay before arrival, pay at property, paid during the trip, unknown, optional). "Paid during the trip" is cash spent on the trip itself (food, fares, entry at the door): when it goes is known, the calendar date isn't, so it has no due date and is saved for by departure like any undated payment -- a true label where "unknown" would be false.

**Scope boundaries.**
- The app plans MY trip. It does not decide whether to attend an event, and does not track or evaluate the decisions of whoever does -- for now, my choir's director, who chooses which competition we go to.
- No airport, hub, or airline is pre-selected or ranked in advance.
- Every change to plan data is recorded in an audit log (what, when, previous value, new value, reason).

## Build plan

Each phase ends with something working, committed, and pushed.

0. ✅ **Setup** — Next.js scaffold, this file, GitHub repo, Vercel deploy of the starter page.
1. ✅ **Auth** — Supabase project linked; magic-link login for my email only; protected app shell; mobile-first layout.
   - Uses Supabase's default Magic Link email template (PKCE `?code=` flow via `/auth/callback`): links must be opened in the same browser that requested them. Built-in email sender is rate-limited (~2/hour).
   - Optional later upgrade: free custom SMTP (e.g. Resend) + Magic Link template using `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email` for cross-device links. `/auth/callback` already handles `token_hash`, so only the template changes.
2. ✅ **Data model** — Migrations for: trips, events, sources, scenarios, budget_lines, payments, savings_entries, fx_rates, decisions, open_items, flight_options/flight_segments, change_log. Enums for information states and budget categories. RLS on everything. Fake seed data. Migrations pushed to the hosted project (seed data never did — hosted tables are empty, RLS confirmed enabled on all 13).
3. ✅ **Rules as code** — Tested pure functions in `src/lib/domain/`, run in CI with Vitest: savings requirement, US/Canada stop check (including territories), event-period arrival/departure check, baggage check, Effective Flight Cost, cost roll-ups by scenario (handling shared lines), currency conversion (with planning-rate kinds).
4. ✅ **Read-only dashboard** — Built only on top of those domain functions. Required monthly saving, trip cost range, payment timeline, deadlines and open items; scenario and target/conservative toggles; charts.
5. ✅ **My inputs** — Record money set aside, mark payments done, edit budget lines with information state and source; audit log writes; data export (export includes `change_log`; importing/restoring from an export is future work — a backup is only half useful without a way back in).
6. **Claude bridge** — Supabase MCP (project-scoped) so research sessions can update data; migrate real numbers from the Project files; the Project's budget file then points to the database.
   - ✅ Claude reads the database through a read-only connector; it never writes directly.
   - ✅ Import proposals (`/import`): a research session's results are pasted as one JSON block (`src/lib/proposals/schema.ts`) and reviewed item by item. Approving runs the same write a form would (`approve_proposal()`), logged in change_log as actor `claude` with the proposal's reason. Rejecting records its reason; nothing is deleted. An update carries the `from` value it saw and is refused if the row has moved since. Actor `claude` is never exempt from the reason requirement, inserts included.
6.4. **Scenario identity: stays and movements** — Added from using the app, not part of the original plan: night counts used to live only as prose inside budget-line descriptions, where a mismatch between the plan's assumed trip length and what's actually scheduled stayed invisible.
   - `stays` (location, start date, nights, kind — event/independent/transit — optional budget line, information state and source) and `movements` (a chain of legs, home to home, each with its own sequence, from/to location, depart and arrive dates/times, mode, optional budget line, booking reference, information state and source). Movements are stored, not derived from stays, so a routing choice is visible as something other than a differently-named budget line, and so Phase 6.5's hard-constraint checks have real legs to apply to.
   - Five checks, surfaced on Scenario Overview as warnings, never blocks: stay nights add up to the trip's travel window; an event-kind stay covers the night before the first event day through the final night; the movement chain is continuous (each leg's from-location matches the previous leg's to-location); every night away is either crossed by a movement or covered by a stay at the right location; every movement has a budget line.
   - A night-by-night strip on Scenario Overview is generated from the movement chain, never typed in, alongside a days-on-the-ground count to eyeball the food budget against.
6.5. **Flights** — Record flight options and their segments, with a source for every fare. Run the existing domain checks against each option and show the result: no US/Canada stop (territories count as US), at the destination before the first official event day begins, departure only after the final event day ends, baggage allows one checked bag of about 23 kg. Show Effective Flight Cost and Total Itinerary Cost. Never rank or score by flight duration, number of connections, or which cities/airports a route passes through — those stay descriptive only.
   - Open question to solve first: there is no automated source of real fares available to this project. Fares are entered by hand from research until that changes.
   - Booked itinerary: once a ticket exists, record what was actually booked, not only the candidates — flight numbers, dates, times, airports, booking reference.
   - Deferred, not forgotten: "catches the flight" — does the traveller reach the departure airport in time to board this specific candidate's return flight. Real question, but not hard constraint 2 (that's leaving the event location on time, independent of any flight — see `findEventDeparture`) — would be its own warning-tier check, not a block. `resolveFlightOptionTiming`'s `returnDepartureAt` already derives the figure it would need.
6.6. **Accommodation** — Same shape as 6.5: candidates first, then what was booked.
   - Candidate stays: name, city, price in its own currency, source, cancellation terms, payment timing, nights covered. One candidate can be marked as the one feeding its budget line.
   - Booked stay: name, address, check-in and check-out dates, confirmation number, contact details.
   - The event-period arrangement is flagged as choir-organised, with my individual cost possibly pending. The app records it; it does not plan the choir's arrangements (see Scope boundaries).
   - Never rank on descriptive attributes. The hard constraints and cost rules (planning-system files 04 and 07, restated under Domain rules above) apply as they do elsewhere.
6.7. **Scenario travel windows** — Added from using the app, not part of the original plan: the travel window lived only on the trip, so two scenarios could never differ in *when* the trip happens -- exactly the comparison the app exists for (a fare for 2-25 July vs. 5-20 July).
   - Each scenario can set its own `departure_date`/`return_date`/`travel_dates_state`/`travel_dates_source_id`, nullable, all-or-nothing together. Null means it inherits the trip's window -- `resolveTravelWindow()` is the one place that decides which wins, and every reader (the savings clamp, the travel-window check, stay-nights and budget-line-nights checks, the Scenario Overview and Scenarios pages) goes through it or its result, never `trips`/`scenarios`' own dates directly.
   - Clearing an override is a separate, explicit action ("Revert to the trip's window"), never a blank field in the regular edit form -- same reasoning as the rest of this app's full-row-replace writes.
6.9. ✅ **The app plans trips, not competitions** — Generalised `competitions` into `events`: zero or more things at a place, on dates, that I must be present for (a competition, a wedding, a conference). A rename and a nullability change, not a new engine -- no `kind` field, no scoring by event type.
   - Dropped `acceptance_status`/`acceptance_decided_on`/`acceptance_source_id` entirely, not just their display: D-015 says the app doesn't track or evaluate whoever decides to attend an event's participation decisions, and whether an event "accepted" me was exactly that -- a leftover of the acceptance safeguard this phase finishes generalising past (#61).
   - `checkEventPresence`'s input carries the event as one nullable object instead of flattened optional fields, so it can tell "no event" apart from "event exists, dates not published" -- two different `not_applicable` reasons where before they collapsed into the same missing fields.
   - Budget category A renamed "Event fees" (was "Competition").
7. **Reports and polish** — Printable budget summary, payment calendar, README with screenshots and the story of the project.
   - Printable trip sheet, readable on a phone: where I sleep each night, how I get between places, what I'm doing each day (activities, with their booking references), flight and booking references, emergency contacts.
   - Saving-method selector: choose flat / one phase at a time / one pot per payment; show only that chart, and make the headline number follow the choice (e.g. "Amount to save during current phase = X").

## Current phase

Phase 6.9 — The app plans trips, not competitions.
