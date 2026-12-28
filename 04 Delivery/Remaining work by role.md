---
type: plan
status: active
tags: [delivery, roadmap, roles, navigation]
updated: 2026-12-28
---

# Remaining work, by role and by area

> **Organiser sections are out of date (28 December 2026).** Use `goathletix-frontend/docs/22-organiser-status.md` for the
> organiser dashboard. The other roles here have not been re-checked.

**Purpose:** one detailed list of everything that is not finished, so work can be split into `GA-###` task notes.
Written 2026-12-01 from the code (frontend `324f1cc` + pulled landing work, backend `dfd3d30`). Where this note and the
code disagree, the code wins. Companion notes: [[04 Delivery/Task board|Task board]],
[[01 Product/Feature status and gaps|Feature status and gaps]], [[04 Delivery/Issue register|Issue register]] (September; partly
stale), `05 Research/reports/Organiser dashboard improvements.md` (organiser M1-M14 and the Next/Later lists),
[[03 Decisions/ADR-010-separate-accounts-per-role|ADR-010]].

**Legend.** *Dead* = the control exists but does nothing or goes nowhere. *Demo* = works only in the browser
(`localStorage` key `ga.demo.v1`), no backend. *Sample* = the page shows invented numbers. Size: S = under a day,
M = 1-3 days, L = about a week, XL = more than a week or needs outside setup.

---

## 0. Decisions only the owner can make

These block or reshape the work below. Nothing here needs code.

| ID | Decision | Why it matters | Blocks |
|---|---|---|---|
| D1 | What was wrong with the onboarding wizards (GA-067, rated "not good" 2026-11-17)? | Wizard rework cannot start without specifics: layout, length, fields, tone? | O-02, S-02, C-02 |
| D2 | Are clubs a fourth role, or the same as academies? | Decides nav, wizard, dashboard and the public club page | C-*, N-04 |
| D3 | Can one email hold more than one account (organiser and seller)? | ADR-010 says separate accounts; auth and the sign-in screens depend on the answer | F-01, X-03 |
| D4 | Payment provider (ADR-007 follow-up): Razorpay, Cashfree, other? | No checkout, refunds, payouts or settlement until chosen | P-04, O-09, S-07 |
| D5 | What does Explore contain? (events feed, partner athletes, blogs, public posts) | Requirements note exists, scope not confirmed | N-01, P-10 |
| D6 | Privacy position for analytics: DPDP consent, IP storage, retention | Admin analytics and tracking cannot ship without it | A-05 |
| D7 | Frontend branch strategy: `main` is weeks stale, `chore/sync-from-monorepo` has no merge base (GA-019) | Blocks opening a pull request | release |
| D8 | Notification providers: email, SMS (DLT registration), WhatsApp | Tickets, reminders, alerts and OTP need them | F-05 |
| D9 | Supabase sign-in setup: URL and anon key in `.env.local`, redirect URLs, providers, SMS | Sign-in is built but not live | F-01 |
| D10 | Coach trainings model (ADR-008 proposed) | Decides the training and batch tables | C-03 |
| D11 | Was the service-role key rotated (GA-001)? | Plaintext copy in `.claude/settings.local.json` | security |
| D12 | ~~Sportifi link~~ | Found: Sportifi India, see section 4b | done |

---

## 1. Foundations (everything depends on these)

| ID | Item | Today | To build | Depends | Size |
|---|---|---|---|---|---|
| F-01 | Real accounts and sign-in | Built (dialog, `/signin`, `/signup`, `/auth/callback`, `/auth/reset`, backend `GET /me`), never run live | Owner setup D9; verify each method end to end; session handling in server components; sign-out everywhere; remove demo sign-in from production builds | D3, D9 | M |
| F-02 | Roles and KYC tables | None. Roles live in `ga.demo.v1` | Migration: `user_roles` (user, role, status, reviewed_by, reviewed_at, notes), `kyc_submissions`; RLS (owner reads own; admin reads all); mirror in `schema.prisma`; guard in NestJS that checks role and status | F-01 | L |
| F-03 | Events API for organisers | `GET /events`, `/events/:id`, `/events/:id/details` only | `POST/PATCH /organiser/events`, publish, unpublish, cancel, duplicate; owner-scoped; DTOs with validation; specs | F-02 | L |
| F-04 | Registrations migration | `20261112000027_registrations.sql` written, **not applied**; backend module exists (`144297a`) | Owner applies it in the Supabase SQL editor; verify tables, indexes and `create_registration`; then smoke-test the module | none | S |
| F-05 | Notifications | None | Provider choice D8; templates (ticket, reminder, OTP, approval); a queue; unsubscribe | D8 | L |
| F-06 | File uploads | None | Supabase Storage buckets with RLS (event banners, KYC documents, certificates, product images, avatars); signed URLs; size and type limits; virus scan decision | F-01 | M |
| F-07 | Payments | Checkout is a preview; nothing is posted | Provider integration, webhooks, refunds, fee ledger | D4, F-01 | XL |
| F-08 | Backend tests | Two starter specs; none for `/events` or registrations | Specs for each new endpoint; e2e for create-event and register | each task | M |
| F-09 | Security re-audit | Old register (Sept) lists unbounded `limit`, open CORS, no rate limit, no health endpoint, raw DB errors returned | Re-verify each; fix the ones still true; add `@Max(100)`, origin allow-list, throttling, `GET /health`, sanitised errors | none | M |
| F-10 | Remove stale duplicate trees | `goathletix-backend/backend` and `/frontend` remain | Needs an ADR first; port the Socket.IO gateway and JWT guard before deleting | ADR | M |

---

## 2. Main page and public navigation (links that go nowhere)

Header primary bar, footer and menus, checked in `components/layout/Header.tsx` and `Footer.tsx` on 2026-12-01.

| ID | Where | Item | Today | To build | Size |
|---|---|---|---|---|---|
| N-01 | Header bar | **Explore** | Opens a mega menu of sports and cities that link correctly; the "See all" in the featured list has no link; Athletics sub-items (Sprints, Middle distance, Jumps, Throws) all go to the same `/sports/athletics` | Real Explore page (D5); working "See all"; athletics discipline pages or filters (needs athletics data, see N-12) | L |
| N-02 | Header bar | **Calendar** | *Dead* ("Coming soon" label) | `/calendar`: month grid and list, filter by sport, city, age and price, add to calendar, share a filtered view in the URL. The homepage already has a calendar component and `.ics` code to reuse | L |
| N-03 | Header bar | **Results** | *Dead* | `/results`: search by name or bib, event results, claim a result, personal bests, certificates. Needs organiser results upload (O-14) | XL |
| N-04 | Header bar | **Clubs** | *Dead* | `/clubs` listing and `/clubs/[id]` detail (live `clubs` table, 27 columns); join or enquire; depends on D2 | L |
| N-05 | Header bar | **Training** | *Dead* | `/training` listing of batches, camps and academies (`training_centers` plus child tables exist); detail and enquiry; depends on D10 | L |
| N-06 | Header bar | **Shop** menu | Opens a menu; every item (Running, Cycling, Shoes, Apparel, Nutrition, Race-day essentials...) is plain text with no link | `/shop` and `/shop/[category]`, product page, cart, checkout (needs seller S-*, F-07) | XL |
| N-07 | Header bar | **Blog** | *Dead* | `/blog` index and post pages; content source (CMS or Markdown); SEO | M |
| N-08 | Header icons | Bell and cart | Cart links to `/sellers`; bell is a static panel | Bell: real notification feed after F-05. Cart: a real cart after N-06 | M |
| N-09 | Header | City picker, search, theme | Work | Keep; add keyboard and phone checks | S |
| N-10 | Footer, Events column | This weekend, This month, Closing soon, Featured, Kids and juniors, Full calendar | All *dead* labels | Each becomes a saved filter on the event listing (query params), plus `/calendar`. Link targets only, once N-02 and filter URLs exist | M |
| N-11 | Footer, other columns | **Results** (Latest results, Search by bib or name, Claim your result, Personal bests, Past events); **Shop** (Running shoes, Cycling gear, Skating, Nutrition); **Organisers** (Publish results); **Company** (About, Blog, Contact, Help centre, Report a wrong listing) | All *dead* | About, Contact and Help centre as static pages; "Report a wrong listing" as a form that writes to a moderation queue (A-03); the others follow N-03, N-06, O-14 | M |
| N-12 | Footer cloud | Popular searches ("Marathons in October 2026", "U14 skating Pune", "AFI-certified track meets", "Free entry events"...) | Most have no link | Make each a real query URL; AFI-certified and athletics need data (N-13) | S |
| N-13 | Data | **Athletics events: 0** in the database; all 10,100 rows are 8 endurance categories with empty `discipline_slugs` | Athletics filter, menu and tiles return nothing | Seed a real athletics batch or rewrite ingestion (GA-009) | L |
| N-14 | Homepage | Mega-search controls (competition, date range, flexibility), distance filter, sort, filters in the URL | Old register says several are not wired; not re-verified | Audit then wire to API and URL | M |
| N-15 | Homepage | Alerts (email or WhatsApp) at the finish line | UI only | Needs F-05 and saved alerts table | M |
| N-16 | Announcement bar and ticker | Content | Static or sample | Source from real data or remove | S |
| N-17 | SEO and quality | Metadata per page, sitemap, structured data for events, 404 page | Partial; `title: "Create Next App"` was an old defect, re-check | Audit and fix | M |

---

## 3. Participant

| ID | Item | Today | To build (acceptance) | Depends | Size |
|---|---|---|---|---|---|
| P-01 | Save for later and Interested buttons (event page) | *Dead*: no click handler | Toggle with optimistic UI; signed-out users are prompted to sign in; state persists; counts shown | F-01 | M |
| P-02 | Saved events and following | None | `/account/saved` list; follow an organiser, club or sport; "closing soon" reminders | P-01, F-05 | M |
| P-03 | Event review form | *Dead*: submit only calls `preventDefault` | Post to the reviews API; only people with a ticket can review; one review each; moderation; shows on the event page | F-01, F-04 | M |
| P-04 | Checkout | UI complete, **preview only** | `POST /orders` from `orderDraft()`, seat holds via `reserved_until`, payment, webhook, booking record, confirmation email with QR ticket, failed and retried payment states | D4, F-07, F-04 | XL |
| P-05 | My tickets and registrations | None | `/account/tickets`: QR, download, add to calendar, transfer to another person, cancel and refund per policy | P-04 | L |
| P-06 | Account page | Demo (roles, add role, sign out) | Real profile (name, DOB, gender, city, emergency contact), saved details to speed up checkout, delete account (DPDP), notification settings | F-01 | M |
| P-07 | Guest checkout then account link | Planned | After the OTP, create or link an account while keeping guest checkout | F-01, P-04 | M |
| P-08 | Comment action on event cards | Unclear if wired | Decide: remove or implement | none | S |
| P-09 | Reminders | UI only | Registration-close and race-week reminders | F-05 | M |
| P-10 | Explore and partner athletes | Not built | Per D5: profiles, photos, blogs, public posts reviewed first; community moderation | D5, A-03 | XL |
| P-11 | Detail pages for clubs, academies, gear | Not built | See N-04, N-05, N-06 | D2, D10 | L each |
| P-12 | Results and certificates for athletes | Not built | See N-03 | O-14 | XL |

---

## 4. Organiser

> Updated 2026-12-28: the organiser table below was written on 2026-12-01 and is out of date. Current completed and pending list: `goathletix-frontend/docs/22-organiser-status.md`.

Reference: `05 Research/reports/Organiser dashboard improvements.md` for the M1-M14 roadmap and the Next and Later lists. Owner decided on 2026-11-19 that all of it will be built.

| ID | Page or feature | Today | To build (acceptance) | Depends | Size |
|---|---|---|---|---|---|
| O-01 | Landing and sign-in (`/organisers`, `/organisers/sign-in`) | Built; another session just reworked the scroll journey | Real email-code sign-in; link "Get started" to the wizard; keep the support anchor | F-01 | S |
| O-02 | Sign-up wizard `/become/organiser` | Built, demo, rated "not good" | Rework per D1; real KYC (PAN, GSTIN optional, bank); document upload; submit creates a pending application; email on decision | D1, F-02, F-06 | L |
| O-03 | Header: bell, help | Bell disabled; help goes to landing support section | Bell shows real alerts (new registration, payout, review); help opens a support form | F-05 | S |
| O-04 | Home | Attention list, next event, sales chart, **sample numbers** | Same layout on real data; attention items for unpublished drafts, near-capacity, pending payments, expiring registration windows, unanswered messages; sales range selector | F-03, F-04 | M |
| O-05 | Events list | Works; rows open the event page; demo data | Server paging and search; filters in the URL; duplicate and archive actions | F-03 | M |
| O-06 | Create event form | Done, single page, **demo store only** | Save through the API; image and banner upload; map and address picker; slug; validation mirrored on the server; preview before publish; submit for review if moderation is on | F-03, F-06 | M |
| O-07 | Edit event | No route, no button | `/organiser/events/[id]/edit` (or inline in the Settings tab); change history; restrictions after sales start (dates, prices) | F-03 | M |
| O-08 | Event page: Overview | Done, sample | Real numbers; setup checklist from actual state; sales timeline; traffic and conversion | F-03, F-04 | M |
| O-09 | Event page: Tickets | Read-only list | Add, edit, reorder; early-bird windows; capacity per category; promo codes; group and member discounts; waitlist; transfer rules; refund policy | F-03 | L |
| O-10 | Registration form builder | None | Questions per sport from the preset; custom questions; conditional fields; writes `event_form_fields`; preview as a runner | F-03 | L |
| O-11 | Event page: Registrations | Sample table | Server search and filters, detail drawer, export CSV and Excel, resend ticket, refund, transfer, notes, bulk email | F-04 | L |
| O-12 | Event page: Check-in | Placeholder | Mobile web app, camera QR scan, manual lookup, offline mode with sync, bib and kit collection, live counts | F-04 | L |
| O-13 | Bibs and kit | None | Bib ranges per category, auto-assign, print, kit collection lists, t-shirt sizes totals | O-11 | M |
| O-14 | Results upload and publish | None | CSV import, validation, publish, certificate template | O-11 | L |
| O-15 | Event page: Settings | Placeholder | Details, unpublish, cancel with participant notice, duplicate, delete draft, team access | F-03 | M |
| O-16 | Messaging | None | Email and SMS to registrants by segment, templates, history | F-05 | L |
| O-17 | Team and roles | None | Invite by email; roles (owner, manager, volunteer, finance); audit log | F-02 | M |
| O-18 | Safety | None | Medical flags and emergency info per runner, accessible only to authorised staff | O-11 | M |
| O-19 | Payouts (`/organiser/payouts`) | Honest empty state | Settlement list, fee breakdown (platform, gateway, GST), TDS, invoices, payout account change with verification | F-07 | XL |
| O-20 | Settings and KYC (`/organiser/settings`) | Shared page; PAN and bank held in browser storage | Own page; documents upload; verification status from admin; never store PAN or bank details in the browser | F-02, F-06 | M |
| O-21 | Global Registrations page | Sample | Cross-event table with the same tools as O-11 | O-11 | M |
| O-22 | Quality | Phone widths of the new pages unchecked; filters not in URL | Check at 375px; keyboard and screen reader pass; URL filters | none | S |
| O-23 | Later list | Per research note | Sponsorships, volunteer management, split payments, white-label registration page, API and webhooks, analytics export, multi-event series | many | XL |

---


## 4b. Competitor check: Sportifi India (sportifiindia.com), 2026-12-07

Read from their public pages (`/for-organizers`, `/features`) in Chrome; the logged-in dashboard is not public and was not opened.
Sportifi positions itself as a "race-day OS" for Indian running events. Our target is parity plus the items marked **More**.

| Sportifi capability | In our plan | Ours today | Our extra (**More**) |
|---|---|---|---|
| Real-time dashboard: revenue, headcount, category fill, gender, age and city splits | O-04, O-08 | Sample charts only | Attention list, next-event countdown, setup checklist, forecast vs capacity |
| Custom registration forms, waves, waitlists, per-category caps, team registration | O-09, O-10 | Not built | Sport presets, conditional questions, runner preview |
| Coupons and promos: percent, flat, capped, per-category, corporate bulk | O-09 | Not built | Campaign ROI per code |
| Corporate bulk-buy links | **new O-24** | Not planned | Company portal with seat allocation |
| Affiliates and referrals: QR codes, magic links, commission auto-tracking, payouts, leaderboard | **new O-25** | Not planned | Club and coach referral partners tied to our directory |
| Razorpay payments, GST invoices, T+2 settlements, rule-based refund windows, one-click refund | O-19, F-07 | Not built | Fee preview before publishing |
| BIB expo and kit collection mobile app with photo evidence | O-12, O-13 | Not built | Offline mode, volunteer roles |
| Timing: RFID and BIB splits into the dashboard | **new O-26** | Not planned | Results feed to the public Results page (N-03) |
| Auto e-certificates with photo and timing | O-14 | Not built | Shareable social card |
| WhatsApp, SMS, email broadcasts by segment, scheduled and templated | O-16 | Not built | Delivery and open tracking |
| UTM attribution, campaign short links `/r/{code}`, campaign ROI | **new O-27** | Not planned | Traffic from our Explore and city pages shown per event |
| Audit log, suspicious-login alerts, two-factor, role permissions | O-17 | Not built | Per-event team roles |
| Import from Townscript or CSV | **new O-28** | Not planned | Map columns, preview before import |
| White-label event page (own logo and colours) | **new O-29** | Not planned | Theme presets |
| First 100 registrations free, onboarded in 24 hours | pricing decision | n/a | D13 below |

New owner decision: **D13** pricing and platform fee model (Sportifi: first 100 registrations fee-free, zero take on refunds).

---

## 5. Seller

| ID | Page or feature | Today | To build (acceptance) | Depends | Size |
|---|---|---|---|---|---|
| S-01 | Chrome | **Shows the runner header and nav** | Standalone header and shell like the organiser (`SiteChrome` list, own layout, `/become/seller`) | none | S |
| S-02 | Landing and sign-up (`/sellers`, `/become/seller`) | Landing built; wizard demo, "not good" | Rework per D1; GSTIN, PAN, bank verification; brand authorisation upload; pickup and returns; admin approval | D1, F-02, F-06 | L |
| S-03 | Overview | Sample | Real sales, attention list (low stock, orders to pack, returns to review) | S-05 | M |
| S-04 | Products list and Add product | Demo | Products API: title, images, variants and sizes (size chart), price and MRP, GST rate, stock, SKU, category, brand, status; review queue; edit and archive; bulk upload CSV | F-02, F-06 | L |
| S-05 | Orders | Sample | Real orders; accept, pack, label, ship, tracking; returns and refunds; SLA timers | N-06, F-07 | XL |
| S-06 | Payouts | Sample | Settlement, GST invoices, commission breakdown | F-07 | L |
| S-07 | Settings and KYC | Shared, demo | Own page, same fixes as O-20 | F-02 | M |
| S-08 | Storefront for athletes | None | Brand page, product page, reviews, cart (see N-06) | S-04 | XL |
| S-09 | Event-linked kit | Concept in the Shop menu note | "Kit for the event you just entered" matched to saved events | P-04, S-08 | M |

---

## 6. Coach and academy (clubs per D2)

| ID | Page or feature | Today | To build (acceptance) | Depends | Size |
|---|---|---|---|---|---|
| C-01 | Chrome | **Shows the runner header and nav** | Standalone header and shell; sidebar items per type (coach or academy) | none | S |
| C-02 | Landing and sign-up (`/academies`, `/become/coach`) | Landing built; wizard demo, "not good" | Rework per D1; certificate upload and verification; venue and fee ranges; approval | D1, F-02, F-06 | L |
| C-03 | Trainings and batches | Demo list and Add | Model per D10: programme, batch, schedule, seats, fee, venue, mode (group, camp, one-to-one); publish; edit; waitlist | D10, F-02 | L |
| C-04 | Students and enquiries | Sample | Enrolment, attendance, fee collection and reminders, enquiry inbox with reply, notes | C-03 | L |
| C-05 | Staff (academy only) | Demo list and Add | Invite, roles, assign to batches, availability | F-02 | M |
| C-06 | Public profile | Preview with an Edit link | Real public page, photos, reviews, availability, verified badge, share | N-04, F-06 | L |
| C-07 | Overview and payouts | Sample | Real fees, occupancy, payouts | F-07 | L |
| C-08 | Settings and KYC | Shared, demo | Same fixes as O-20 | F-02 | M |
| C-09 | Club role | Open | Per D2: club page, members, events hosted, fixtures | D2 | L |

---

## 7. Platform admin (nothing exists)

| ID | Item | Today | To build | Depends | Size |
|---|---|---|---|---|---|
| A-01 | Admin app and roles | None; the demo "Approve this application" button stands in | Protected `/admin`; admin role in F-02; audit trail | F-02 | M |
| A-02 | Application review queues | None | Organiser, seller, coach and academy applications: view documents, approve, reject, request more info (updates the banner users already see) | A-01, F-06 | L |
| A-03 | Content moderation | None | Event approvals, product review, reviews, "Report a wrong listing", partner athlete posts | A-01 | L |
| A-04 | Support tools | None | User lookup, refunds, disputes, impersonation with log | A-01, F-07 | L |
| A-05 | Analytics dashboard | None | Post-ticket feedback, clicks, traffic; privacy settings per D6 | D6 | L |

---

## 8. Cross-role issues to fix on the way

| ID | Issue | Detail | Size |
|---|---|---|---|
| X-01 | Chrome inconsistency | Organiser has its own header; seller and coach do not (S-01, C-01) | S |
| X-02 | Role switcher | `RoleSwitcher` and `/account` "Add a role" conflict with ADR-010 (no sideways links). Remove or rework; the runner header's account menu also lists role dashboards | M |
| X-03 | Demo layer must not ship | `ga.demo.v1` stays for demos only behind a flag; real routes read real data | M |
| X-04 | Labels | Pages with invented data carry a "Sample data" tag; remove each tag as its page goes live | ongoing |
| X-05 | CLAUDE.md palette | §7 says orange; live is teal `#12B4A0`; needs a short ADR | S |
| X-06 | Housekeeping | Tracked `.DS_Store` (GA-012), NestJS starter `README`, hardcoded `localhost:3000` (check), `app.enableCors()` unrestricted | S |
| X-07 | Browser verification | The Browser pane does not play animations, so GA-017 motion needs a human check | S |

---

## 9. Suggested order

| Wave | Goal | Items |
|---|---|---|
| 1. Make the surface honest | Every visible link works or is removed; every role has proper chrome | N-02, N-07, N-10 to N-12 (static pages and filters), S-01, C-01, X-02, O-22 |
| 2. Make it real for organisers | An organiser can create, edit, publish and sell | F-04, F-01, F-02, F-03, O-06, O-07, O-09, O-10 |
| 3. Make registration real | A runner can pay and get a ticket | D4, F-07, P-04, P-05, F-05 |
| 4. Run the race | Organiser operations on race day | O-11, O-12, O-13, O-18 |
| 5. Other roles | Seller and academy parity | S-02 to S-08, C-02 to C-08, A-01 to A-03 |
| 6. Discovery depth | Results, clubs, training, shop, Explore | N-01, N-03 to N-06, P-10, N-13 |

## 10. Update obligation

Close an item by setting its Today column, linking the `GA-###` note and the commit, and updating
`memory-bank/activeContext.md` in the same change.
