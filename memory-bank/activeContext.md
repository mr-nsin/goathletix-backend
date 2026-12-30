# Active Context: GoAthletix

**Last reconciled: 2026-12-29.** This file is the session entry point — read it first, before reading
code. It is deliberately short. Keep it that way: it is loaded every session, so every line costs
context. Detail belongs in the linked notes, not here.

## Current state (2026-12-29) — read this first

- **2026-12-30, pushed (backend e3ab8d7, frontend 26521e5):** organiser verification document upload (table `organizer_kyc_documents`, bucket needs SQL `20270111000001`, **not applied**), gallery upload, `GET /v1/events/:id/results`, Hindi team/virtual sections, live add-on sales page, warn-only boot check for optional SQL. Not tried live or signed in. Details: frontend `docs/22`.
- **2026-12-30, uncommitted:** seller stock reservation for a future checkout (`seller/stock-reservation.service.ts`, no route). **SQL `20270110000001` NOT applied** (run after `20270109000001`); tried only in PGlite on a cut-down schema. Details: GA-078 row 18b.
- **2026-12-30, uncommitted:** one chart style everywhere (owner approved, locked Overview included): solid bars, merged data updates, shared components under the old chart API. Stat cards larger and softer with bright icons on every dashboard (owner request, Overview included). Explore cards rebuilt (details, hover and entrance motion). Organiser and seller page designers, add-on/upgrade purchase, winner verification, seller order cancel built by subagents. SQL checked live: `20270108*` and `20270109000001` applied; **not applied:** `20270110000001` (stock reservation) and `20270111000001` (documents bucket). Do not run `npm run build` in the backend while the dev server is up (it crashes it).
- **2026-12-30, uncommitted:** organiser page design (`/organiser/page-design`, draft/publish on `/o/<slug>`), add-ons and upgrades bought after registration (separate order per purchase), winner verification. **SQL `20270108000001`-`3` NOT applied**; not tried signed in. Details: frontend `docs/22`.
- **2026-12-30, uncommitted:** seller store page design (themes, colours, fonts, 14 blocks, draft/publish, undo/redo), order cancel (**SQL `20270109000001` NOT applied**), product restore, variant and coupon editing, go-live checklist, low-stock filter. Sample data only: viewed headless at 375/768/1440 (1920 for some themes); nothing tried signed in.
- **2026-12-30, uncommitted:** `/explore` redesigned (search bar, sport tabs, shop-style filters, grid; all filters in the address) and the header Explore menu links into it. 'Closing this week' and 'Certified courses' stay inactive (no data/API filter). Viewed 375/1440 light, 1440/768 dark.
- **2026-12-29, pushed (backend 765cd23, frontend 3dfe35b):** `/explore` page (phase 0), shop filter icons, organiser reminder emails with QR, read-only `/v1` API for organiser keys, booker edits on `/my-entries`; security review findings fixed. SQL `20270107000001_event_reminders.sql` applied; both tables verified 2026-12-30. Reminders need SMTP and `UNSUBSCRIBE_SECRET`. A transfer now issues a new ticket code, emails it to the new holder and hides it from the buyer (not tried live). Open: `TRUST_PROXY` proxies must overwrite `X-Forwarded-For`; nothing tried live.
- **2026-12-29, pushed:** seller video upload (`POST seller/:sellerId/videos`, bucket `store-media`; SQL `20270106000001` applied, bucket verified 2026-12-29), storefront category tiles the seller picks, product discipline tags, product editor restyle, organiser guide link removed from seller footer. Backend 1414, frontend 503 tests pass; 17 seller pages no sideways scroll at 375/768/1920 (sample data). Video upload and tile fields not tried.
- **2026-12-29, pushed:** seller screens restyled to the organiser design (table/cards on Products, charts, stat tiles); dropdowns inside side drawers fixed in `hub.css` (not clicked through after the move). Viewed at 1440 with the local demo account; 768/1920 and live data not viewed; product editor not restyled. Seller footer still shows an "Organiser guide" link.
- **2026-12-29, pushed:** seller storefront editor at `/seller/storefront` (reorder, add, remove and edit blocks; laptop/phone preview via `/preview/frame/storefront`), `GET/PUT /seller/:sellerId/storefront`, public store reads the saved layout; CSV import takes `sizes` and `colour`. SQL `20270105000002` applied and verified 2026-12-29. Backend 1413 and frontend 500 tests pass; editor viewed in the sample workspace at 1440 light/dark and 375 light; not signed in, 768/1920 not viewed.
- **2026-12-29, pushed (frontend 1bdc607):** seller page renders from a list of blocks (frontend `lib/store/storefront.ts`). Next: seller storefront editor and saving the layout (needs SQL in supabase/pending). Only the default layout exists; dark mode, real photos and video playback not viewed.
- **2026-12-29, pushed (frontend fb06342):** organiser Events is a table with a cards switch; bar charts are striped capsules, on the locked Overview too (owner approved that change); stat icons solid; no sidebar/header dividers. Signed-in screens and dark mode not viewed.
- **2026-12-29, later, pushed (frontend f972798):** shared iPhone/MacBook/tablet preview frames (`components/device`); landing editor rebuilt after Dukaan (tool rail, theme try-on, click-to-edit, full screen, undo/redo, colour sets, own published event in preview); dashboards use `--page-max` width with no drawn scrollbars (owner asked; overrides the 1440px centring in CLAUDE.md section 12 for dashboards); cookie notice is a centred bar. Not viewed signed in, dark mode or editor on phone.
- **2026-12-29, pushed (backend d3d7c8e, frontend d5bb485):** shop, seller and product pages redesigned with a tagged sample catalogue (`lib/store/catalogue.ts`, shown only while no real product exists); sidebar icons; iPhone/MacBook preview frames (wallet pass frame on locked Designs changed with owner approval). The 2026-12-29 notes below that say uncommitted are committed. Signed-in screens and tablet width not viewed.
- **2026-12-29 second round, uncommitted:** organiser participant hub, import undo, field locks, ID proof, size chart, favicon, reels, add-on bundles, sale end time, traffic reports, embed domains; seller shop links, emails, agreement mechanism. Not built: add-on links after registration, category upgrade, group link, winner verification, API docs (no endpoint accepts API keys). **SQL `20270103000001`, `20270104000001`-`000007`, `20270105000001` applied and verified 2026-12-29.** Backend 1404, frontend 496 tests pass; no `next build`, nothing rendered.

- **2026-12-29, uncommitted:** organiser items built (refund everyone, double-payment guard, ticket resend, report sections, event updates; SQL `20270102000001` applied, verified). Seller KYC onboarding, PAN in Vault, bank details, `/shop`, tags and CSV import built; **SQL `20270103000001_seller_kyc.sql` NOT applied**, and production boot stops at the schema check until it is. Backend 1381 and frontend 494 tests pass. Nothing rendered or tried signed in.

- **Seller rule (owner 2026-12-29):** a store is onboarded only after KYC and approved from the admin portal only. The API now refuses to activate a store without verified KYC, and rejecting KYC suspends a live store. The pulled `/staff/marketplace` page still exists; approvals belong in the admin portal (GA-073).
- **2026-12-29:** `c1315d9` / `2bd5d8a` added online payments, email, uploads and seller launch; SQL `20261231000001`, `000002`, `20270101000001` applied and verified over the API. Payment and email env names: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` (presence in `.env` not checked). Parts of the half-built list and of `01 Product/All features list.md` predate these commits.

- **Organiser, half-built (audit 2026-12-28):** no mark-paid button, add-ons not sold at checkout, cancellation refund rules
  unused, SEO/pixel fields ignored, participant team members have no screen. Full list: frontend `docs/22`.

- 2026-12-28 (pushed): the `buyer_details_only` and `show_remaining` event switches now reach the public page and checkout (`GET /events/:id/details` returns both). Places-left now hides unless switched on (default off). Sportifi comparison and remaining gaps: frontend `docs/23`, last section. 

- 2026-12-28 approval-based entry and on-spot registration built (`registrations/entry-gate.ts`, `organiser/entry/`, `/events/:id/apply`, `/organiser/applications`). SQL `20261230000041` applied; tables and columns verified over REST 2026-12-28 (RLS and unique index not verifiable from here).

- 2026-12-28 platform fee rule (`buyerFeePct`, no rate set), duplicate copies courses, webhook secrets encrypted (`WEBHOOK_SECRET_KEY`, not in `.env` yet). SQL `20261230000042` (webhooks only for confirmed entries) run by the owner; a function body cannot be read over REST, so not verified from here. Signed-in screens and a real booking not tested.

- 2026-12-28 GA-077 built and pushed: header bell, help requests, event history, custom link, venue pin, course builder, desk waivers, group/member discounts, virtual runs, website embed, webhooks, series, race photo links. Eight SQL files `supabase/pending/20261230*` applied by the owner; tables and columns verified over REST 2026-12-28 (triggers not verifiable from here). Signed-in testing not done. Gaps: custom domains and checkout do not take slug URLs; member emails unverified; help requests have no staff screen. Local ports: backend on 4000 while another project holds 3000 (launch names `goathletix-backend-4000`, `goathletix-frontend-api4000`).

- **2026-12-24, "Your session ended" errors (fixed, uncommitted):** two causes. The auth guard answered 401 when Supabase was unreachable (backend log: `fetch failed`); it now retries once and answers 503. The frontend organiser and seller sources kept the token they were built with; they now read the current one at call time (`lib/freshToken.ts`).

Branch `feat/implement-main-page-mockup` in both repos, pushed. Checks and counts are in `progress.md`.

- **Organiser dashboard:** the listed work is built, but see the half-built items above, including website builder (GA-074, 8 templates, custom
  sections, extra pages, A/B), custom domains (no certificate provider yet), 7 confirmation styles, 1-10 feedback, live Overview,
  and a page design pass with a shared kit in the frontend `components/portal/pagekit/`. What is left needs a provider or a signed-in test.
- **Seller dashboard (GA-075):** phase 1 built and pushed. Owner order: finish organiser work before more seller work.
- **Next after seller:** coach and academy, then the admin console (GA-073; PAN review lives there, no `/staff` pages).
- **GA-076 (2026-12-24):** surveys, public forms, organiser page, find ticket, questions, privacy and DNS re-check built and pushed;
  SQL `20261228000001` and `20261229000010`-`000013` applied. Signed-in screens not tested.
- **SQL:** nothing pending as of 2026-12-29.
- **Never checked:** any signed-in screen against the live database, a real custom domain, a real store.
- **Waiting on the owner:** payment and email keys, WhatsApp/SMS provider; hosting and certificates; an organiser test
  account; whether organiser contact email/phone may stay publicly readable; service-role key rotation (GA-000) if not done.
- **Events and Reports redesign (2026-12-24, uncommitted):** `/organiser/events` is a card list (`pagekit/EventCards`); Reports has
  sections with per-section CSV (`/organiser/:id/[events/:eventId/]reports/sections[.csv]`, audited `report.export`, no SQL).
  Signed-in screens seen only with stubbed data.
- **Traps:** dev server may serve stale CSS after shell edits (re-save the file). Kill nothing you did not start.

- **GA-076 stream B (2026-12-24, uncommitted, not rendered):** organiser page fields, `/find-ticket`, Ask the organiser with
  `/organiser/questions`, cookie choice, data export and deletion request, scheduled domain re-check, preview landing style.
  SQL `20261229000011` to `13` in `supabase/pending/` not applied.

## Read order and authority

When two sources disagree, the higher one wins and the lower one gets corrected.

1. **The code** — always ground truth.
2. `04 Delivery/Issue register.md` — all open issues (6 blockers), frontend and backend.
3. `04 Delivery/GA-018-product-reliability-and-ux-roadmap.md` — verified findings + phased plan.
4. `01 Product/Feature status and gaps.md` — PRD vs reality. `01 Product/UI-UX improvement plan.md` — design specs.
5. `04 Delivery/Task board.md` + `GA-###` notes — what is in flight and who owns it.
6. `PROGRESS.md` (workspace root) — cross-repo rollup.
7. This file + `progress.md` — narrative.

**Do NOT trust** `techContext.md` or `projectbrief.md` — FastAPI/OpenRouter/Mem0/Algolia are aspirational.

## History: event page work (2026-10-21)

**Event page vertical is shipped and polished.** Four showcase events render the full Luma-style
layout with seeded sample data. The last seven GA tasks all landed; the branch is
`feat/implement-main-page-mockup` on both repos, up to date on origin.

- `goathletix-backend` HEAD: `b6c7a57` or later — includes migrations 0024/0025/0026 declarations,
  `/events/:id/details` v3 returning 90-key event + 11-key organiser + 5 child-table arrays,
  `supabase/seeds/0001_event_page_showcase.sql` and `0002_event_page_media.sql`, and `.claude/`
  (agents, hooks, settings) with `settings.local.json` gitignored.
- `goathletix-frontend` HEAD: `ea6d926` — Luma event page with floating action rail, gradient
  nav indicator, section-reveal + checkpoint timeline, savings ribbons, animated fill bars,
  fact-strip ticket cards, course-map thumbnails, sticky Register bar.

## Schema state

**Migrations 0012–0026 are APPLIED** to the live database:

- 0012–0023 (verified 2026-10-06): 84 tables, discipline taxonomy, geocoding, ticketing scaffolding.
- 0024/0025 (verified 2026-10-19 via `/events/:id/details` live smoke).
- 0026 (`20261019000026_event_page_fields.sql`, applied 2026-10-19 by owner, verified over REST):
  114 event-page columns + 10 new tables (event_awards, event_checkpoints, event_resources,
  event_offers, event_itinerary_days, center_batches, center_coaches, center_media, center_reviews,
  products). All constrained vocabularies (`events_amenities_known`, `events_women_safety_known`,
  `event_categories_documents_known`, `clubs_facilities_known`, etc.) are enforced — seed values
  must map to the controlled slugs.

Seeds `0001_event_page_showcase.sql` and `0002_event_page_media.sql` fill four showcase events
(fe2f7043 ultra marathon, dee4ce05 gravel race, b6951a6a trek, 4011e73d tennis) with rich page
content, past-year photos and per-category course-map image URLs.

## Multi-agent workflow (new 2026-10-20)

- **Coordinator = Opus** (this session). Writes GA task notes, dispatches, audits diffs, merges, pushes.
- **All seven subagents = Sonnet** (vault-scribe = Haiku) via `model:` frontmatter in
  `.claude/agents/*.md`. Model split is committed to the backend repo.
- Pattern established: write exhaustive task note with scope + settled facts + acceptance → dispatch
  to Sonnet in a worktree → audit diff vs declared scope → tsc/eslint/pglast verify → merge → push.
  First two trial runs (GA-056, GA-058, GA-059) all landed cleanly with correct judgement calls.
- `.claude/` lives in both the workspace root (live for the current cwd) and `goathletix-backend/.claude/`
  (committed, portable). Hook paths are relative so both work.

## Role dashboards and partner sites (2026-11-30)

**Direction (ADR-010):** participant, organiser, seller and coach/academy each have a separate account, sign-in, onboarding
and dashboard. No role switcher, no sideways links. Everything runs on the **localStorage demo layer** (`ga.demo.v1`,
`lib/demo/store.ts`); no real roles, KYC or events API yet. Frontend branch `feat/implement-main-page-mockup`, HEAD `324f1cc`
plus pulled landing work (`f17bd5f`); backend HEAD `88f9b26`.

- **Organiser workspace (GA-069, shipped 2026-11-24):** `/organiser` and `/become/organiser` run on their own chrome
  (`components/organiser-dash/DashHeader.tsx`); `SiteChrome` STANDALONE hides the runner header, bar and footer for
  `/organisers /academies /sellers /organiser /become/organiser`. Home = attention list + next event + sales.
  `/organiser/events/[id]` has tabs (Overview, Registrations, Tickets read-only; Check-in and Settings are placeholders).
  `/organiser/events/new` is a real single-page form (draft or publish, multi-day dates, ticket categories) saving to the
  demo store only. Pages that show invented numbers carry a "Sample data" tag.
- **Onboarding (2026-12-07):** wizard shows a progress bar and an icon heading per step (no capsule row); submit goes to `/organiser` with a welcome panel (create first event or skip); `/organiser/events/new?guided=1` is a stepped form. Home has gender, age and city splits (sample). Sportifi India comparison: `04 Delivery/Remaining work by role.md` §4b.
- **Not yet in the organiser dashboard:** event edit, ticket editor, form builder, check-in PWA, bibs, kit, exports, team
  invites, audit log, promo codes, email, medical flags (roadmap M1-M14 in `05 Research/reports/Organiser dashboard
  improvements.md`). No "Sportifi" organiser product could be found; reference products were Let's Do This, Race Roster,
  RunSignup, Posh.
- **Seller, coach and academy dashboards** still use the shared portal and the runner header; their `/become/*` pages are the
  shared wizard. GA-067 onboarding wizards were rated "not good" by the owner; specifics never given. Clubs as a fourth
  role and one-email-many-accounts are open decisions.
- **Backend registrations** module exists (commit `144297a`); migration `20261112000027_registrations.sql` is **not applied**.

## Event page truth (post GA-059)

Layout: image + floating-right action rail → right column with icon-only quickbar on eyebrow row
(Save/Interested/Share, no label), title, badges, date tile, **venue card** (whole card = directions
link), host, action card (Register CTA + urgency), **At a glance** tinted grid, **Social links**
bare row below image, sticky section nav with gradient indicator sliding between tabs, **ticket
cards** redesigned to screenshot-5 pattern (sport eyebrow + status pill / title + category pills /
description / bordered fact strip of Entry·When·Eligibility·Format·Cut-off / inclusions / price +
animated capacity bar), About/Course/Format/Eligibility/Schedule/Prizes/Policies/FAQ sections with
gray full-width underline on each heading, aside with organiser (sm icons), docs & links, sponsors.

Section headings: no accent bar; gray 1px full-width underline. Nav indicator uses
`linear-gradient(90deg, var(--accent), color-mix(cyan))`. Hover never translates — only colour +
shadow ring, so icons don't jump.

Palette on this branch: `--accent: #12B4A0` (teal), `--cta: #FF385C` (red). Dark mode: `#37DAC3`
accent. **CLAUDE.md §7's claim of indigo/orange is stale** — needs the ADR-002 update.

## Established facts — do not re-investigate

- **ADR-001 DONE.** `events` has `start_date` + `end_date` (not `event_date`). `events.service.ts`
  queries them. `reminder_type` enum value `'event_date'` is a reminder kind, not a column.
- **ADR-003 accepted.** Phantom trading tables don't exist in the live DB; they're prisma residue.
- **Network:** 5432 is firewalled, Supabase REST only via corporate proxy (`.npmrc` host,
  undici `ProxyAgent` with `tls.getCACertificates`). `main.ts:6` must read `HTTPS_PROXY` before
  bootstrap. `curl` from git-bash can't reach Supabase through the proxy; use Node.
- **No DDL from here.** PostgREST can't `ALTER` or `CREATE TABLE` — migrations only run from the
  Supabase dashboard SQL editor. Seeds too, if they use types that need the service-role session.
- **Browser pane doesn't composite frames** — rAF never fires; verify ARIA/DOM, not motion.
- **Nine files in the stale `goathletix-backend/backend/src/` tree** are the unported Sprint-3 slice
  (Socket.IO gateway, JWT strategy with `super-secret-fallback`, open CORS). GA-005 is port-and-harden.
- `crawler.py` imports `urllib`/`re` but never calls them; "extraction" is ~15 hardcoded events.
  GA-009 is a rewrite.
- `.DS_Store` is still tracked (GA-012 open).
- **Forcepoint intermittently blocks Supabase.** Returns HTML or 500; clears within minutes.
- **Turbopack sometimes misses `globals.css` edits.** Stop the frontend, delete `.next`, restart.

## Branch state

Both repos are on `feat/implement-main-page-mockup`, pushed. `goathletix-frontend/main` is
weeks stale and `chore/sync-from-monorepo` has no merge base with it. GA-019 branched from the sync
branch, so it inherits that problem — decide the reconciliation before opening a PR.

## Event page layout (2026-11-05)

Luma-style top block from 900px: `left | right` (photo + Social event links | title, action, At a glance). The header
Hosted-by line and the wide banner were removed; the venue row is borderless with the pin in a calendar-style tile and a
plain arrow. Below it **one full-width column** of sections (no section nav, no sidebar; Reviews after Venue, Documents and
Sponsors after the FAQ). Body text from About down is larger via `.ev`-scoped card tokens (homepage cards unchanged).
Tickets are full-width rows with distance pills above; the Show / Sort / Your age panel is switched off
(`FILTER_PANEL = false` in `TicketFinder.tsx`). No tints and no "places left" on rows (owner rejected both). Row **Add**
button + sticky selection bar (`TicketPicker`) and the fixed bottom bar both open **checkout**. Primary buttons use
`var(--grad)`. Platform ticketing only; external stays information only.

## Checkout (GA-064, 2026-11-05)

`/events/<id>/checkout?t=<ticketId>&q=<qty>`: Tickets → Participants (booking contact, per-seat details, age checked on
the category's age-as-on date, T-shirt, qualifying result, emergency contact) → Review & pay (method picker, waiver and
policy consent) → Confirmation (booking number, ticket stubs, .ics). Client-only render, draft in sessionStorage.
**Payment is a preview**: no provider (ADR-007 open) and no accounts (`orders.user_id` / `tickets.buyer_id` NOT NULL →
profiles), so nothing is posted. `orderDraft()` in `src/lib/checkout.ts` already uses `orders`/`tickets` column names.
GA-065: participant questions come from config: an event's `event_form_fields` rows (now returned by
`/events/:id/details` as `form_fields`) override a **sport preset** in `src/lib/registrationFields.ts`; T-shirt,
qualifying, doubles-partner and under-18 guardian fields are added per ticket. Catalogue and research:
`01 Product/Registration form fields by sport.md`. No organiser builder UI yet.

## Shipped GA tasks (recent)

- GA-043 /events/:id/details endpoint
- GA-044 Luma-style event page (desktop + phone)
- GA-045 design skills market research
- GA-046 event detail field model by sport
- GA-047 migration 0026 draft
- GA-048 details endpoint existing fields (0024/0025)
- GA-049 event page v2 with organiser details + category finder
- GA-050 /events/:id/details v3 with 0026 fields
- GA-051 showcase seed (0001_event_page_showcase.sql)
- GA-055 media seed (0002_event_page_media.sql) + course map images
- GA-056 aid-station vocab icons (Sonnet trial 1)
- GA-057 sticky Register bar + aid-station mini cards + CTA glow
- GA-058 section reveals + ticket interactive + checkpoint timeline (Sonnet)
- GA-059 ticket card redesign with fact strip (Sonnet)
- GA-060 event reviews API, GA-061 reviews UI, GA-062 ticket rows + one-column body, GA-063 distance tabs + sticky selection bar
- GA-064 checkout flow with preview payment (frontend only)
- GA-065 registration form fields per sport + `form_fields` in the details endpoint
- 2026-10-22 polish (post-GA-059): removed the ticket hover-disclosure (sibling cards no longer jump),
  fact strip + What's included locked to 2 columns, Organiser aside is `position: sticky` so Documents
  and Links stay in view while the main column scrolls.

## Sign-in (GA-066, 2026-11-15)

Built, **not live until the owner configures Supabase** (project URL and anon key in the frontend `.env.local`, redirect URLs,
Email/Google/Phone providers, SMS DLT registration; steps in the GA-066 note). Mobile code is the default, with email + password
and Google beside it; dialog plus `/signin`, `/signup`, `/auth/callback`, `/auth/reset`; backend `GET /me` behind
`SupabaseAuthGuard`. Local branches only (not pushed). No real sign-in has been run. Next: owner setup, then checkout creates
or links an account after the OTP (guest checkout stays), then saved events.

## Organiser events API and publish gate (2026-12-10)

Uncommitted. `organiser/:organizerId/events` (list, get, create draft, edit draft, publish) with unit tests; not run against
Supabase and the frontend still uses demo data. Migration `20261210000030` (free = no KYC, paid = lite check or full KYC)
is **not applied**: owner runs it in the Supabase SQL editor after 0028 and 0029.

## Next, in order

**The detailed, per-role list (with IDs, owner decisions and build order) is `04 Delivery/Remaining work by role.md`.** Header links Calendar, Results, Clubs, Training, Blog are dead "Coming soon" labels, the Shop menu items have no links, and ~20 footer labels are plain text (N-02 to N-12 there). Event-page Save and Interested and the review form submit are dead (P-01, P-03).


00. **Explore tab** (owner request 2026-11-10). Requirements in `01 Product/Explore, community and analytics.md`:
    Explore page, partner athletes (profiles, photos, blogs, public posts reviewed first) and an admin dashboard for
    post-ticket feedback, clicks and traffic. Nothing built. Needs the owner to confirm what Explore contains
    (open decision 1) and the privacy items (DPDP, IP addresses). Phase 1 onwards needs sign-in, which does not exist.
0. **Organiser form builder** (starts from the sport preset, writes `event_form_fields`), after accounts exist.
1. **Real checkout backend:** choose the payment provider (ADR-007 follow-up), accounts/sign-in, then a NestJS
   `POST /orders` that takes `orderDraft()` and holds seats via `tickets.reserved_until`.
1. **Memory bank maintenance:** this file was 9 days stale; the update obligation needs to actually run
   each shipping task. New sub-step for every GA task: edit `activeContext.md` in the same commit.
2. **Decide GA-019 landing** — the no-merge-base problem blocks the PR.
3. **GA-002 CLAUDE.md palette:** section 7 still claims orange/indigo. Live is teal `#12B4A0`.
   Needs an ADR-002 decision commit + CLAUDE.md fix.
4. Club detail page (new GA, uses live `clubs` 27 columns from migration 0026).
5. Academy / training-center detail page (uses `training_centers` + child tables).
6. Gear/product detail page (uses `products` 16 columns + specs/size_chart jsonb).
7. **Blocking data gap** still open: `sport=athletics` returns 0; all 10,100 rows are the 8 endurance
   categories with `discipline_slugs=[]`. Ingestion rewrite (GA-009) or a seeded athletics batch.

## Update obligation

Whoever finishes a unit of work updates this file **in the same change** — blocking facts, branch
state, established facts, next steps. Correct anything that has become false rather than appending;
this file must stay short enough to read every session. Append historical narrative to `progress.md`.

<!-- 2026-11-15: sign-in dialog now on shadcn Dialog/Tabs/Input OTP; popup 1000x700 fixed; see GA-066 handoff update. Frontend changes uncommitted. -->

<!-- GA-067 (2026-11-16): demo sign-in + /become/* wizards + role dashboards + /account, localStorage only. Routing and chrome superseded by the section above. -->

## 2026-12-10 frontend UI pass (committed e0b5f64 on `goathletix-frontend` branch `feat/implement-main-page-mockup`)
- Auth: runner `/signin`, `/signup` and organiser `/organisers/sign-in` are two separate cards (animated panel left, form right), centred to page width, fixed card height. Organiser sign-up ends on a "You are in" choice: guided event form or dashboard.
- Wizards: organiser/coach sports use `SportMultiSelect` (field kind `sports`); "events organised so far" and "per year" are optional.
- Create-event form (`components/portal/EventForm.tsx`) is 7 sections (About, When, Where, Tickets, Participants, Contact, Policies), modelled on Sportifi's form. A free event needs no KYC; a paid event shows a KYC notice (GA-070). Visibility public / unlisted / private.
- Info/legal pages exist (`/about /contact /help /terms /privacy /refunds /grievance`) and all footers link to them. Policy pages are marked Draft: company name, support channels and Grievance Officer details are still owner facts.
- Device rule: root `CLAUDE.md` section 12 (not in either repo) plus `npm run audit:viewports`. Last audit (375/768/1440, 37 pages): 0 overflow; tiny tap targets down 15 to a few on `/organiser/events/new` inputs.
- Phone search bar (`MegaSearchBar`) is now a 2x2 grid. **Open:** its popovers are wider than the screen on phones (418/402/462/778px); focus is lost after deleting a ticket row in EventForm; the hidden auth panel still animates below 1000px.
- Dev-server gotcha: Turbopack served stale CSS and crashed under leaked headless Edge. Clear `frontend/.next` and restart via `preview_start`. Kill only your own headless browsers (match their temp profile dir), never all `msedge`.
- Not done: media/SEO/survey/referral sections of the event form; Canva artwork (connector not authorised); `/` and `/sports/*` phone checks in dark mode and tablet.

## 2026-12-11 organiser onboarding rework (frontend, NOT committed)
- Sportifi feature inventory written: `01 Product/Sportifi feature inventory.md` (about 35 organiser modules, per-feature status). Unread/unknown modules are marked as such.
- Organiser onboarding is now two layers. Sign-up stays short (email code, name, type, phone, sports). The old 5-step PAN/bank wizard is replaced by a "Path to verified" checklist at `/become/organiser` (`components/wizard/VerifyChecklist.tsx`, sections in `lib/demo/wizards/organiser.ts`): identity, PAN (free-event tier); address, bank, company details if company/trust (paid tier); GST optional. Sections save one by one (`updateProfile` in the demo store); submit needs all required sections plus the terms tick. Dashboard shows a progress card.
- Direction fixes: signed-out organiser routes now go to `/organisers/sign-in?next=…` (was the runner `/signin`); the organiser sign-in honours `next` (organiser paths only) and shows "signed in as … continue" for an existing session; runner sign-in links to organiser sign-in and back.
- Still OPEN (owner): free events publishing without review (GA-070). The checklist copy states the proposal.
- Demo only: PAN card photo keeps the file name; no real KYC, no penny-drop, no document upload.
- Not done: coach and seller wizards unchanged (memory note says ask before editing); runner sign-up not reviewed in depth; backend `POST /organiser/applications` (GA-070 item 4) not started.
- Dev-server gotcha repeated: after the working directory changed, every route 404ed and later the server exited 134; `.next` clear + `preview_start` fixed it each time.

## 2026-12-11 later: free events without PAN, GA-071 started (frontend, NOT committed)
- Owner decision: free events publish on contact details only; PAN moved to the paid tier. Draft organisers now reach the dashboard (guard change) and can publish free events; Events and Registrations are open to all organisers.
- GA-071 (organiser feature parity with Sportifi, phases 0-6) created and on the Task board. Phase 0 and Phase 1 built: event editor extras (media, FAQ, SEO, surveys, referral reward, links), per-event settings dialog, fees and add-ons (`eventCfg` in the demo store), edit route `/organiser/events/[id]/edit`.
- Next: Phase 2 (coupons, participants tools, cancellations, runner requests). Public event page does not yet show the new editor fields.


## 2026-12-16 update (remaining-work plan, waves 1 to 3)
- Backend: audit-log read, ticket-type edit, participants add/import/export, team, staff KYC review (`STAFF_USER_IDS` env allowlist, fails closed), event-day marks, public rate limit (`PublicThrottleGuard`, `TRUST_PROXY`). Migrations 0030-0041 live; `supabase/pending/` SQL for `event_categories.is_active` and `event_day_*` was applied by the owner on 2026-12-16. New SQL goes to `supabase/pending/`, never `supabase/migrations/`.
- Frontend: live workspace, ticket types, participant tools, audit, redemptions, team, `/staff/kyc`, public certificate and unsubscribe pages, live check-in desk, vitest.
- Remote branches: `main` + `feat/implement-main-page-mockup` only. Open: owner sign-in test of every live screen; providers (payment, email/WhatsApp, storage); `UNSUBSCRIBE_SECRET` and `STAFF_USER_IDS` set in the backend `.env`.

## 2026-12-18 update (review work packages WP1 to WP8, all pushed)
- **Database:** every file in `supabase/pending/` (0001 to 0006 of 2026-12-16 and 2026-12-18) was applied by the owner and verified read-only against the live API on 2026-12-18 (columns, tables and the functions `confirm_order_tickets`, `release_expired_reservations`, `mark_event_day`). `supabase/manual/..._42_FINAL_clear_plaintext_pan.sql` is NOT applied (irreversible; needs backup and Vault check). New SQL still goes to `supabase/pending/`, never `supabase/migrations/`.
- **Built (code, tests green: backend 515, frontend 255):** real organiser onboarding and retry on `/organiser/me` errors; free orders confirm at once, 15-minute seat holds, registration rate limits and optional captcha (`CAPTCHA_SECRET`); sale rules enforced server-side (settings, ticket types, coupons, waivers, fees, ages); edit, pause, cancel, postpone, duplicate, delete for events; five team roles with a permission map on every organiser route (a test fails when a route has none), invitations by link, bank and PAN owner-only with a 24-hour cooldown; live reports, refunds due and full participant CSV; atomic idempotent event-day marks, persistent offline check-in queue, paged people; 14 demo-only pages marked Not available yet for live accounts.
- **Never run signed in.** No Supabase URL or anon key in the frontend `.env.local`, so no live screen has been used by a real organiser. Backend dev port 3000 may be taken by another project (`dhankhoj`): the preview tool then picks 3002 and the frontend `NEXT_PUBLIC_API_URL` must match.
- **Package manager:** repos switched to pnpm 10.28.2 on 2026-12-17 (other machine); pnpm installed here, node_modules still from npm.
- **Open:** WP9 config consumers (tabs, surveys, divisions, bib scheme, ticket page, guest manage-booking), WP10 security hardening (CORS allowlist, helmet, audit on all mutating routes, unsubscribe by POST), WP11 results, waitlist, teams, WP12 test and operations spine plus rendered checks. Cancelled and postponed banner on the public event page. Providers still blocked on the owner: payment, email and WhatsApp, file storage. See `04 Delivery/GA-071-organiser-dashboard-critical-review.md`.

## 2026-12-19 update (WP10 security, WP12 tests and rendered QA)
- **Built:** CORS allowlist (`CORS_ORIGINS`; set it before production), security headers, global sliding-window throttle (`THROTTLE_USER_PER_MIN`, `THROTTLE_IP_PER_MIN`), unsubscribe via POST, audit interceptor on every organiser and staff mutation, request ids, two-person PAN reveal, PAN cleanup procedure (`supabase/manual/README-pan-cleanup.md`, `scripts/check-pan-vault.js`), HealthModule (`/health`, `/health/ready`), production boot schema check (`SCHEMA_CHECK=off` skips), tenant-isolation and route matrix tests. Backend 712 tests, frontend 257.
- **Rendered QA:** `04 Delivery/GA-071-rendered-qa-2026-12-19.md` (42 pages, 4 widths, 2 themes, 0 overflow; 4 defects fixed). Event page content, signed-in screens and 32 pages' screenshots not checked.
- **Owner SQL not yet applied:** `supabase/pending/20261219000001_security_hardening.sql`.
- **Open:** OrganiserManagerGuard returns 500 for a non-UUID organiser id; KYC "needs more info" needs a CHECK change; hero search placeholder clipped on `/`; RPC integration tests on a local Postgres not built.

