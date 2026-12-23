# Active Context: GoAthletix

**Last reconciled: 2026-11-30.** This file is the session entry point — read it first, before reading
code. It is deliberately short. Keep it that way: it is loaded every session, so every line costs
context. Detail belongs in the linked notes, not here.

## Update 2026-12-23 (GA-074 website builder and custom domains)
Built, uncommitted: added sections, extra pages, menu labels, hero picture link; CORS for verified domains; organiser bar on custom hosts; sitemap; DNS re-check on open; A/B restarts on a new version B; Overview probes up to 60 upcoming events. Owner applied 20261224000003 and 20261226000001/2 on 2026-12-23. To apply: `supabase/pending/20261228000001_landing_content_size.sql`. Details in the GA-074 note.

## Update 2026-12-23 (GA-072 second pass)
Built, uncommitted: organiser `GET/PATCH .../profile` (brand name, contact, website; branding rename now audits old and new name too), audit log actor names and `GET .../audit-log/people`, `PATCH` for one result row and one roster member, sample data for Results/Waitlist/Teams, Wallet ticket print CSS. No SQL. Signed-in live rendering not checked. Open owner decision: may a verified organiser rename freely (today yes, audited). Status per row in the GA-072 audit note.

## Update 2026-12-16
Branch `codex/ga-071-organiser-feature-parity`: organiser API modules for GA-071 are in `src/organiser/` (see `progress.md`). Migrations 0030-0042 are not confirmed applied; the sections below predate this work.

## Update 2026-12-23 (message log and WhatsApp templates)
Per-participant message log reuses `notification_log` (broadcast send already writes queued/skipped rows; nothing is delivered, no provider). New reads: `GET organiser/:id/events/:eventId/messages` and `.../messages/summary` (participants.read, recipient never returned). `GET audit-log?entityId=` added. WhatsApp template drafts: `organiser/:id/whatsapp-templates` CRUD (communications.read/send), allowed placeholders only, status draft/ready (no Meta claim). Pending SQL `supabase/pending/20261223000002_message_log_whatsapp_templates.sql` NOT APPLIED; code answers `setup_needed` until it runs. UI: Communicate tabs Compose | Sent | WhatsApp templates; Participants detail tabs Details | Messages | Activity.

## Update 2026-12-22 (GA-074 phases 2 and 4)
Built, uncommitted: organiser default style (`/organiser/:id/landing-defaults`, inherited by events), microsite `/o/<slug>`, templates poster and spotlight, A/B test of hero and button text. Pending SQL `20261224000003` and `20261226000002_landing_experiment_counts.sql` NOT APPLIED. Details in the GA-074 note.

## Update 2026-12-24 (GA-074 phase 1, landing pages)
Event landing page templates built, uncommitted: shared module `landing.ts` in both repos, `GET/PUT organiser/:organizerId/events/:eventId/landing` (events.read / events.write), `landing` on `GET /events/:id/details` (published only), editor tab + `/organiser/events/[id]/landing`, public `EventPage` applies a published config. Pending SQL `supabase/pending/20261224000003_event_landing_config.sql` NOT APPLIED; until then the API says `available:false` and every page is Classic. Custom domains (phase 3) untouched.

## Update 2026-12-24 (confirmation styles x7, feedback 1-10)
Seven booking-confirmation styles (classic, pass, boarding, stamp, celebration, minimal-tick, wallet; `src/components/checkout/confirmation/looks.tsx`) with CSS-only one-shot animations and a static reduced-motion render; public `GET /confirmation-styles` (built-in list when the table is missing); feedback is now 1-10 with tags (POST /registrations/feedback; organiser summary has promoters/passives/detractors/score/top_tags). Pending SQL, NOT APPLIED: `supabase/pending/20261224000001_confirmation_styles.sql` and `20261224000004_feedback_scale_10.sql`. Research: `04 Delivery/GA-072-confirmation-styles-research.md`. The retired key `compact` reads as classic.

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

## What's happening right now (2026-10-21)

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

## 2026-12-21 update (participant side, WP9, growth pack, operations pack, header and loading screen)
- **Built:** My tickets with QR and Manage booking (`/account`, `/me/tickets`), organiser move-ticket-type, cancelled/postponed/paused banner, non-UUID organiser id now 404; WP9 divisions, pre-event survey, team entries, bib scheme (auto-assign on confirm), custom tabs; Insights, tracking links (campaigns/affiliates/referrals), lucky draw, social kit; war room, task manager, recycle bin, branding; animated header icons, modern notifications panel, larger sidebar text, loading skeleton, code resend timer.
- **Modules registered in app.module.ts:** HealthModule, GrowthModule, WorkspaceModule.
- **Owner SQL not yet applied:** `supabase/pending/20261221000003_growth_tools.sql` (tracking links, draws, orders.source_code) and `20261221000004_workspace_tasks_bin_branding.sql` (organiser_tasks, events.deleted_at, organizers.brand_color). Screens show a calm "not set up yet" notice until then.
- **Still not live (organiser pages):** participant-hub (adds nothing over Participants), add-ons (needs payments), api-keys, integrations. Not built: WP11 results/waitlist/teams, guest manage-booking, organiser decision screen for participant cancellation requests, ticket transfer action, price-difference settlement.
- **Never rendered signed in:** every new screen above. Backend 807 tests, frontend 289. Backend eslint reports pre-existing errors in main.ts, seed.ts, supabase.service.ts (untouched by this work).
- **Website weight:** `next build` fails offline (Google Fonts blocked). Unused deps proven by grep: three, gsap, date-fns, @tiptap/extension-color, @fontsource-variable/manrope (keep jsdom: vitest needs it). public/ is 13 MB; logo.png 1.4 MB. Not yet changed.
- **Git over the corporate proxy:** push with `git -c http.proxyAuthMethod=basic push ...` (default auth tries Kerberos and fails randomly with SEC_E_NO_CREDENTIALS).

## 2026-12-22 update
- **Previous session crashed with 4 agents still running.** Partial work survived on disk (uncommitted):
  - Backend: src/organiser/competitions/ (WP11), src/organiser/platform/ (api-keys, participant-hub), src/organiser/registrations-admin/guest-tickets.service.ts, modified ownership-registry.ts, tenant-isolation.spec.ts, organiser-participants.service.ts (bib change), registrations-admin.{dto,controller,service}, organiser-ops.spec.ts.
  - Backend SQL (not applied): supabase/pending/20261222000002_bib_and_kyc.sql, 20261222000003_results_waitlist_teams.sql, 20261222000004_platform.sql. Participant-requests agent did not need SQL.
  - Frontend: LiveApiKeys.tsx, LiveIntegrations.tsx, modified pageStatus.ts and types.ts.
- **Finishing in progress:** one agent per module to inspect and complete (participant requests + guest page, bib UI + KYC frontend, WP11 frontend screens, platform participant hub + pageStatus).
- **New backlog opened: GA-072** (shorter sport-aware Create Event form, ticket-confirmation layout styles, platform communications tab per participant, WhatsApp template configurator, event info page redesign, post-purchase feedback modal). Starts after the four in-flight modules land.

## 2026-12-22 — finishing landed
- **Shipped on top of 2026-12-21:** organiser cancellation Approve/Reject with optional refund + auto-promote of the oldest waitlist entry; organiser direct ticket transfer; guest manage-booking at `/t/<token>` (public page, noindex); bib assignment as one Postgres function with JS fallback; unplaced-bib list in the dialog; lucky draw ticket-type filter; KYC "needs_more_info" status with "Ask for more info" modal; WP11 results (public `/events/:id/results`), waitlist (public join + organiser promote with copyable invite URL), team member roster (participant GET/POST/DELETE); API keys CRUD; Integrations reference page; Participant hub summary.
- **Registered in app.module.ts:** CompetitionsModule, PlatformModule (on top of HealthModule, GrowthModule, WorkspaceModule).
- **New pending SQL (not applied):** 20261222000001 (tickets.transferred_at), 20261222000002 (assign_bibs + KYC), 20261222000003 (results, waitlist, teams), 20261222000004 (api keys).
- **One route placement to review:** KYC "needs more info" mounted on the staff controller `POST /staff/organisers/:orgId/kyc/request-more-info` (not `/organiser/:orgId`), because the sibling KYC approve/reject are staff-only; owner may want to move it.
- **Still not done, in scope:** rendered walkthrough signed in (none of the new screens seen in a browser); add-ons and payment/email/WhatsApp/storage providers; Overview redesign (locked, needs explicit approval); site-weight cleanup.
- **GA-072 opened** for the next slice: shorter sport-aware Create Event form, ticket-confirmation layout styles, platform communications tab per participant, WhatsApp template configurator, event info page redesign, post-purchase feedback modal.

## 2026-12-22 — SQL state update
- **Applied by owner 2026-12-22:** supabase/pending/20261221000003_growth_tools.sql and supabase/pending/20261221000004_workspace_tasks_bin_branding.sql. Growth tools (tracking links, lucky draw, orders.source_code) and workspace tools (organiser_tasks, events.deleted_at, organizers.brand_color) are now live; the "not set up yet" notices on Insights/Campaigns/Affiliates/Referrals/Lucky draw and Task manager/Recycle bin/Branding should clear.
- **Still not applied:** 20261222000001 (tickets.transferred_at), 20261222000002 (assign_bibs + KYC needs_more_info), 20261222000003 (results, waitlist, teams), 20261222000004 (api keys).

## 2026-12-22 — Participants redesign, loader kit, admin plan
- **Built, in this commit:** Participants stat strip (5 tiles that filter the list), registrations-by-day chart, ticket-type donut, count pills with Clear filters and a Comfortable/Compact toggle, backed by `GET organiser/:organizerId/participants/stats`; shared loader kit `src/components/hub/loaders.tsx` (SkeletonBlock/Rows/Cards, HubLoader, ChartSkeleton, QueryBoundary) on about 25 screens; workspace splash fade-out.
- **Where it shows:** the stat strip and charts render only for a signed-in live organiser (`LiveSwitch` maps `registrations` to `Participants.tsx`). The demo workspace still shows the older `ParticipantsManager` in `OrganiserPages.tsx`. Rendered through a temporary route (since deleted) in the demo source at 375/768/1440/1920, light and dark: 0 overflow, and the layout looks right. Real-account rendering: not checked.
- **Known gap:** four row-select checkboxes are flagged as tiny controls at 375 (pre-existing style). Skeleton and splash animations judged from code only.
- **Audit note:** `/organiser/participants` is not a route. The real path is `/organiser/registrations`.
- **STAFF_USER_IDS facts:** see GA-073. Needs two or more distinct staff ids for the two-person PAN reveal; read at backend start.
- **New note:** `04 Delivery/GA-073-admin-console.md` (platform admin dashboard for events, organisers, sellers, coaches, academies).

## 2026-12-22 — all pending SQL applied
- Owner applied 20261221000003/04 and 20261222000001..04. Verified read-only over the PostgREST schema description: tickets.transferred_at, organizer_private.kyc_requested_fields, function assign_bibs, events_results, events_waitlist, events_waitlist_invites, team_members, organiser_api_keys, organiser_tracking_links, organiser_draws, organiser_tasks, orders.source_code, events.deleted_at, organizers.brand_color all present. The widened kyc_status CHECK cannot be seen over REST (owner ran their own verify).
- **No pending SQL remains.** The new screens no longer show "not set up yet".
- "Powered by GoAthletix" now shows once on the dashboard (the footer); removed from the old Participants screen and the shortcuts dialog. Certificate and ticket-design credit lines are user toggles on locked screens and stay.

## 2026-12-22 — GA-072 items 2 and 6 built (uncommitted)
- **Confirmation looks and post-booking feedback.** Look per event is `event_settings.confirmation_template` (classic default), picked in event Settings > Booking confirmation. Feedback is `booking_feedbacks` (one row per ticket), public `POST /registrations/feedback`, organiser read `GET organiser/:organizerId/events/:eventId/feedback`, card on the live event Overview tab.
- **Not applied:** `supabase/pending/20261223000001_confirmation_and_feedback.sql`. Until it runs: details and settings answer classic, feedback answers `{saved:false}`, the organiser card says it is not set up. Nothing breaks.
- **Locked screens untouched.** The confirmation chooser is NOT in Designs > Ticket (correction to the original GA-072 text, now fixed there).
- **Open:** the feedback prompt is an inline card below the confirmation, not a modal. The account ticket page (`/account/tickets`) does not use the confirmation looks. Demo-mode feedback does not exist (needs a real ticket id).

## 2026-12-22 — event page and landing pages
- Public event page: one hero image only (the wide banner shows only when there is no cover/poster), section nav sits directly under the key facts. Owner asked for custom domains and landing-page templates like Dukaan and Zoho Backstage: planned as GA-074 (templates, customisation, organiser microsite, custom domains; domain hosting decision open). "Landing page" is a new nav entry, NOT inside the locked Designs screen.
- Known sample-data oddity: the Tata Mumbai Marathon sample says "Registration has closed" while the announcement bar says entries close in 5 days; the announcement bar shows a raw "needs registration_closes_at" tag.

## 2026-12-22 — organiser round 3 finished (uncommitted until push below)
- **Built:** short sport-aware Create Event form + guided 5-step flow + public-card preview; booking confirmation styles (event Settings, NOT locked Designs) + skippable feedback prompt + organiser feedback card; per-participant message log views (reads `notification_log`), Sent view, WhatsApp template configurator with phone preview (Communicate); event page redesign (key facts, sticky register panel, desktop side-rail "On this page" nav, one hero image, full header width); bib retry keeps saved scheme; lucky-draw redraw honours "skip earlier winners"; demo workspace shows the new Participants; Insights click counts + state split; click tracker wired into EventPage and organiser card.
- **Pending SQL (owner applies, in order):** 20261223000001 confirmation_and_feedback, 000002 message_log_whatsapp_templates, 000003 draw_exclude_previous_winners, 000004 event_click_counts. Until applied, every new feature degrades gracefully (classic style, "not set up", clicks stay 0).
- **Planned:** GA-073 admin console (KYC folded in, no /staff pages), GA-074 landing page templates + custom domains (hosting decision open).
- Checks at commit: backend tsc clean, jest 58 suites / 884 tests; frontend tsc clean, eslint 0 errors, vitest 37 files / 340 tests.
- Not checked: signed-in live rendering of any new screen; calendar click has no control on the event page yet.

## 2026-12-23 — all pending SQL applied again
- Owner applied 20261223000001..04. Verified read-only over the API: event_settings.confirmation_template, booking_feedbacks, whatsapp_templates, organiser_draws.exclude_previous_winners, event_click_counts, record_event_click(). **No pending SQL remains.** (notification_log index not visible over REST; owner ran the script.)

## 2026-12-22 — organiser completion audit (uncommitted)
- **Note:** `04 Delivery/GA-072-organiser-completion-audit.md` (table of 30 rows with fix and status).
- **Fixed in this pass (frontend only, no SQL):** role route gate (`NoAccess`) and per-action role gating on events, tickets, coupons, waitlist, results, lucky draw, tracking links, communicate, participants; event workspace tabs Reports, Waitlist, Results, Teams; events list search and filter; `Status` retry; Modal focus trap; PageHeader tab arrow keys; readable audit-log actions; stale coupon warning removed; developer wording removed from "not switched on" notices.
- **Remaining (no provider needed):** edit brand name, contact and website in Settings (needs endpoint); audit log "Who" names (needs join); demo data for Results, Waitlist, Team rosters; row-level edit of results and rosters. Provider-bound: add-ons, payouts, sending messages.
- **Not checked:** signed-in live rendering and real non-owner roles.

## 2026-12-23 — GA-074 all phases, confirmation styles, Overview redesign (committed)
- Built: GA-074 phases 1-4 (8 landing templates, editor, organiser default style, /o/<slug> microsite, A/B of hero and button, custom domains minus certificate provider), 7 animated confirmation styles (DB catalogue) and 1-10 feedback, live organiser Overview (signed-in accounts had been shown the SAMPLE Overview; fixed inside OverviewDashboard, LiveSwitch untouched), organiser audit fixes, event page round 2, five unused packages removed, editor and QR decoder lazy-loaded.
- **Pending SQL (owner applies, in order):** 20261224000001, 000003, 000004, 20261226000001, 000002.
- Env for custom domains: PLATFORM_HOSTS, CUSTOM_DOMAIN_TARGET, NEXT_PUBLIC_PLATFORM_HOSTS; each custom origin also needs CORS_ORIGINS. Hosting/certificate provider not chosen.
- **Next:** seller dashboard phase 1 (GA-075; an earlier agent was stopped before writing anything), then coach/academy, then admin (GA-073).
- Checks: backend tsc clean, jest 63/1004; frontend tsc clean, eslint 0 errors, vitest 45/412. Signed-in live rendering not checked.

## 2026-12-22 � GA-075 seller dashboard phase 1 (uncommitted)
- **Built:** `src/seller/` (SellerModule in app.module.ts): guard by `sellers.owner_id` / `seller_members` (owner, manager = club_role admin, staff = member; strangers get 404), permission map, products CRUD + submit + archive, variants and stock, overview, orders/returns/reviews/payouts/team reads, profile. Frontend `src/lib/seller/*` + `src/components/portal/seller/*`; shell and role guard have a small seller branch.
- **Fact:** the product/seller guard triggers do not protect service-role writes (`is_staff_session()` is true for service_role), so the API enforces "never self-approve" and "price/photo edits re-enter review" itself.
- **Live DB (read-only check):** all marketplace tables exist and are empty. No stores yet, so live rendering was never seen; only specs cover it.
- **Pending SQL, NOT APPLIED:** `20261225000001_seller_dashboard.sql` (`sellers.banner_url`, `seller_audit_log`). Without it the banner is not saved and seller changes are not audited (one log warning).
- **Out:** payments, shipping, email/WhatsApp, uploads, KYC submit, team invites, return replies. Note: `04 Delivery/GA-075-seller-dashboard.md`.

