# Organiser Dashboard UI Patterns (events / race registration platforms), as of Dec 2026

Scope note: ~18 searches/fetches. Primary sources are vendor help centres and changelogs. Many marketing claims are flagged. Items I could not source (Notion, Mixpanel, Eventbrite/Posh internals, Mobbin teardowns, Cal.com/Tremor/shadcn specifics, WCAG contrast numbers) are listed under Gaps and should not be treated as researched.

## 1. What 8-12 patterns make a dashboard feel modern and fast rather than a generic admin template?

### Takeaway
The sourced evidence points to: one-page/low-menu structure with URL-persisted filters (Plausible), a command menu that can replace navigation (Vercel, Linear), saved views (Linear, Shopify), a calm low-chrome visual hierarchy (Linear refresh), a short "today" home (Airbnb), customizable widgets with period comparison (Stripe), sparklines that show direction only, and honest labelled empty states. The 12-pattern list below combines sourced facts with my inferences.

### Cited Findings
- Plausible has no navigation menu or sub-menus and no custom reports to build; every metric is clickable to filter the whole dashboard; filters can be stacked and persist across refresh so filtered views can be bookmarked — [Plausible guided tour](https://docs.plausible.io/guided-tour); [Mintlify summary of Plausible docs](https://mintlify.com/plausible/analytics/features/dashboard)
- Plausible treats "realtime" as a period on the same one-page dashboard (auto-refresh every 30 s), not a separate report; "current visitors" = page loads in last 5 minutes — third-party comparison via [Plausible realtime page](https://ingest.plausible.io/real-time-web-analytics) (marketing copy; treat as company positioning)
- Vercel Command Menu opens with Cmd/Ctrl+K, can be a complete replacement for traditional dashboard navigation (regular menus remain for mouse/touch), and also searches docs (Shift+D shortcut) — [Vercel docs: Command Menu](https://vercel.com/docs/personal-accounts/command-menu)
- Vercel's navigation redesign: resizable, hideable sidebar; unified links across team and project levels; later made default for all users — [Vercel changelog: new dashboard navigation](https://vercel.com/changelog/new-dashboard-navigation-available); [rollout](https://vercel.com/changelog/dashboard-navigation-redesign-rollout)
- Linear's design refresh kept information density but reduced visual noise: smaller/fewer icons, removed coloured team-icon backgrounds, dimmed sidebar so it recedes, softened/reduced borders, compact tab bar; default palettes moved from cool blue-leaning gray to a warmer, less saturated gray ("too warm looked muddy"); weight reserved for task-central content — [Linear: behind the latest design refresh](https://linear.app/now/behind-the-latest-design-refresh)
- Linear command menu uses fuzzy search; shortcut hints highlight the key pressed; page-level views with inline filters can be saved as custom views — [Linear changelog](https://www.linear.app/changelog) (search snippets cite 2026 entries; Linear changelog dates in the results looked inconsistent, verify before quoting dates)
- Stripe Home: customizable widgets (Add/Edit/Apply), preset or custom date range, selectable time unit (daily/hourly for one week), and a third dropdown to choose a comparison range; figures are labelled estimates — [Stripe support: Dashboard home charts](https://support.stripe.com/questions/dashboard-home-charts-overview)
- Stripe Apps docs: a sparkline sits inline next to a KPI value to give directional context at a glance and shows shape, not numbers — [Stripe Apps chart layout](https://docs.stripe.com/stripe-apps/patterns/chart-layout); [sparkline component](https://edge-docs.stripe.com/stripe-apps/components/sparkline)
- Shopify index pattern: filter tabs, search, sortable columns, bulk selection and bulk actions; docs advise one source of truth for filters, sort, cursor and selected IDs; Polaris Table was updated to match the admin — [Shopify resource index pattern](https://shopify.dev/docs/api/app-home/patterns/templates/resource-index); [Polaris 2.0 RC notes](https://shopify.dev/changelog/what-s-new-in-polaris-2-0-0-rc-1)
- Airbnb host app: bottom nav reduced to Today, Inbox, Calendar, Insights, Menu; Today = single "home base" for reservations, requests, inquiries, news and alerts — [Airbnb host resources](https://www.airbnb.com/d/mayhostnews); [Rental Scale-Up analysis](https://www.rentalscaleup.com/what-airbnbs-new-today-host-tab-and-price-comparison-tool-with-booking-com-say-the-companys-priorities/) (secondary)
- Luma activity view shows status history and check-in records incl. which host/manager made each change (audit trail) — [Luma: managing your guest list](https://help.luma.com/p/managing-your-guest-list)

### Inferences
Twelve buildable patterns for Next.js 16 / Tailwind v4 / framer-motion:
1. **Calm chrome, dense content**: warm-neutral light surface, hairline borders, dimmed sidebar, no coloured icon tiles (Linear).
2. **Today-style home** that answers "what needs me now" before charts (Airbnb Today, Luma/Eventbrite live counts).
3. **Cmd+K palette that navigates AND acts** (jump to event, find registrant, "send message", "export CSV"), with visible shortcut hints (Vercel, Linear).
4. **URL-as-state**: filters, sort, tab, date range, selected drawer ID all in search params (Plausible bookmarkable filters; Shopify single source of truth). Use `nuqs` or `useSearchParams`.
5. **Saved views as tabs** above tables ("All", "Unpaid", "Needs waiver", "Checked in") (Shopify filter tabs, Linear saved views).
6. **Click-to-filter metrics**: clicking a KPI, chart segment or ticket category applies it as a table filter (Plausible).
7. **Period + comparison control** (this week vs previous period) shared across all cards (Stripe).
8. **Sparkline = direction only**, number carries the fact; always paired with text value and delta (Stripe Apps guidance).
9. **Drawer for inspect/edit one record in context; modal only for destructive/confirm** (inference; no source fetched; see Q on drawers in Gaps).
10. **Live feed as a mode of the same page**, not a separate report; 30 s polling or SSE with "last updated" stamp (Plausible, RunSignup 30 s sync).
11. **Audit trail on every registrant** (who changed status, who checked in) (Luma).
12. **Honest empty/loading/error states** that differ by cause (see Q4).

### Gaps
- Did not find a primary design teardown (Mobbin/Page Flows/Refero/SaaSFrame) for any of the listed products; Dribbble/Behance case studies not reviewed.
- Notion, Mixpanel, Fathom, Cal.com UI, Radix, shadcn/ui and Tremor patterns were not researched.
- No source found on drawers-vs-modals; recommendation is my judgement.
- Typography/density numbers (font sizes, row heights) not sourced; Linear's article does not discuss typography.

## 2. What should the organiser Home screen contain, in priority order?

### Takeaway
No platform publishes a canonical home spec. Evidence supports: a single "today/needs attention" surface (Airbnb Today), real-time sales and check-in data in the main app (Eventbrite), customizable KPI widgets with comparison (Stripe), and cross-event participant/revenue scope (Let's Do This). Priority order below is my synthesis.

### Cited Findings
- Let's Do This organiser dashboard spans participants, events, marketing, partners and revenue across all events; per-event dashboard handles entries, ticket/booking-form setup, marketplace page content and participant emails; a Customers view lists all participants and bookers across events for support queries; partners see registrations arriving in real time with search/sort — [LDT help: organizer dashboard collection](https://intercom.help/ldt-partner-help/en/collections/2945443-organizer-dashboard); [LDT: search and view all customers](https://intercom.help/ldt-partner-help/en/articles/8889891-search-and-view-all-your-customers) (help pages partly dated; LDT overview article URL returned 404 on fetch)
- LDT also lists waitlists/register-your-interest, bundles, payment plans, bulk-buy discounts, bibs/waves and manual transfers as dashboard-managed features, plus an AI assistant ("Nova") with benchmark insights (some features waitlisted, marketing copy) — same LDT help links above
- Eventbrite Organizer app shows live check-in and sales data in-app — [Eventbrite check-in app](https://www.eventbrite.com/features/check-in-app/) (marketing)
- Posh redesigned its Organizer Dashboard with expanded analytics, advanced table search and better filtering; "Kickback" gives promoters unique tracking links with per-channel analytics; AI assistant gated to orgs with $500+ net revenue — [Posh University: new organizer dashboard](https://university.posh.vip/university/post/meet-poshs-new-organizer-dashboard) (promotional)
- Race Roster: event dashboard reviewed weekly by directors for registration numbers and fundraising (testimonial); transaction and payout reports, exportable reports, saveable participant report templates, real-time events overview, director access settings — [Race Roster features](https://raceroster.com/features); [demo page](https://raceroster.com/demo); [director access](https://raceroster.com/features/director-access-and-settings) (vendor pages; older blog posts)
- Airbnb Today unifies reservations, requests, inquiries, news and alerts on one screen — [Airbnb host](https://www.airbnb.com/d/mayhostnews)

### Inferences
Proposed Home priority order:
1. **Needs your attention** (actionable, count-badged, each row links to the filtered table): failed/pending payments, unverified KYC/payout details, waiver or form gaps, transfers/refund requests, unanswered participant messages, capacity near limit, event with missing required setup.
2. **Next event strip**: nearest event, days to go, registrations vs capacity, one primary CTA (Open race-day mode within N days, else Continue setup).
3. **Setup checklist** (only while incomplete; collapsible; each step deep-links; persists state server-side).
4. **KPI row** (registrations, net revenue, capacity filled, payout pending) with period comparison, real sparklines, honest empty state.
5. **Sales over time** stacked by ticket category with event selector.
6. **Live registration feed** (latest 10, name, ticket, amount, relative time).
7. **Upcoming events list / all events table** with status chips.
8. **Payout and compliance status** (next payout date, amount, hold reason).
9. **Team/activity** (recent actions by teammates).
Home should be cross-event; event workspace tabs: Overview, Registrations, Tickets, Form builder, Check-in, Payouts, Messaging, Settings.

### Gaps
- No vendor documents their home-screen priority order; ordering is inference.
- Eventbrite web dashboard home, Posh dashboard layout details, and Luma host home (beyond guest list/check-in) not fetched.
- No sourced evidence on setup-checklist designs (Shopify setup guide search returned nothing specific).
- Workspace tab set is the project's own and not validated against a competitor source.

## 3. What does best-in-class race-day check-in look like?

### Takeaway
RunSignup's RaceDay CheckIn is the most fully documented benchmark: multi-method lookup, offline operation with sync, dynamic bib assignment, on-site changes and waivers, group check-in, kiosk modes, PIN-locked station config and a live control dashboard. Luma and Eventbrite add role-limited check-in staff and ticket-type scoping.

### Cited Findings
- RunSignup check-in methods: QR code, camera bib scan, barcode scanner, name search; QR carries registration ID and is included in the confirmation email; "Quick Check-In" camera-only mode for scanning registration and bib QR codes — [RunSignup: Why directors use RaceDay CheckIn](https://info.runsignup.com/raceday-checkin-app/); [Help: check in participants](https://help.runsignup.com/support/solutions/articles/17000141615-raceday-checkin-app-checkin-participants-4-)
- Works with no signal and syncs on reconnect; late registrations reach devices within ~30 s; volunteer check-in/out needs a connection; bib assignments and changes sync to RunSignup and RaceDay Scoring — [RunSignup RaceDay CheckIn](https://info.runsignup.com/raceday-checkin-app/); [App Store listing](https://apps.apple.com/us/app/raceday-checkin/id1434451638)
- RunSignup advises that if a venue is truly offline, consider Starlink or a non-app backup coordinated with the timer — [RunSignup CheckIn App Q&A](https://info.runsignup.com/webinars_events/checkin-app-qa/)
- Dynamic bib assignment at pickup (no pre-sorting) or pre-assigned bibs; staff can edit registration details, switch events, change corral/wave; aid-station tablets can move runners to a shorter distance — [RunSignup RaceDay CheckIn](https://info.runsignup.com/raceday-checkin-app/)
- Linked registrations (family/team) check in together, skipping absentees; missing/age-based waivers collected on site with signature capture — same source
- Kiosk mode: results lookup, medical tent in/out timestamps (downloadable), info stations (e.g. shirt size); emergency contact access; each device loads only the events its station needs; PIN-protected station configs; Timer Dashboard shows check-in progress live; device activity reports downloadable — same source
- Luma: check-in requires Luma's own scanner (phone camera app won't work); check-in staff role can scan, check in and view guest list but cannot download list, edit event, or message guests (requires Luma Plus) — [Luma: check in guests](https://help.luma.com/p/check-in-guests-for-in-person-events); [guest list](https://help.luma.com/p/managing-your-guest-list)
- Eventbrite Organizer: camera QR scan with confirmation; duplicate/invalid code errors; manual search by name/email with swipe-to-check-in; choose ticket types to check in; check-out mode; auto-check-in for door sales; check-ins sync across devices; check-in needs admin/owner/permitted role — [Eventbrite check-in app](https://www.eventbrite.com/features/check-in-app/); [help: organizing an event](https://www.eventbrite.co.uk/help/en-gb/articles/741083/). Offline claim comes only from one Eventbrite UK marketing blog ([onsite operations tools](https://www.eventbrite.co.uk/blog/onsite-operations-tools-eventbrite/)); verify.
- Race Roster: onsite app for registration and check-in, bib number search, barcode scanner, registration kiosk and manager dashboard — [Race Roster onsite check-in](https://raceroster.com/products/timing-tools) (older blog posts; confirm current)

### Inferences
Spec for GoAthletix race-day mode / control tower:
- **Scan-first screen**: full-width camera, large green/amber/red result card with name, bib, distance, wave, T-shirt size; audible + haptic; auto-reset in ~2 s; manual search one tap away.
- **Offline-first**: local IndexedDB/SQLite roster per device, queued writes with idempotency keys, visible "Offline - 14 pending" badge, conflict rule (first check-in wins, second shows "already checked in at 08:12 by Priya").
- **Resolve exceptions inline**: missing waiver, unpaid, wrong distance, transfer, bib swap, without leaving the scan result.
- **Station config** locked by PIN; devices scoped to event/station.
- **Control tower** (desktop/tablet): checked-in vs registered by wave/distance, throughput per station per 15 min, device online/offline status, exceptions queue, medical/lost-property, broadcast message to participants.
- **Staff role**: scan + view list only, no export or message (Luma pattern).
- Printed/emailed fallback list and a documented no-connectivity runbook (RunSignup's own advice).

### Gaps
- No independent field reviews of offline reliability; claims are vendor-authored.
- Did not fetch Luma's check-in page body beyond search summary, nor RunSignup's webinar PDFs.
- No data on scan latency benchmarks or throughput targets (people per minute per station).
- Zoho Backstage and other organiser apps appeared in results but were not reviewed.

## 4. What anti-patterns should be avoided (sample numbers, vanity charts)?

### Takeaway
Sourced guidance is thinner than hoped: empty states should be accurate about cause, offer one next step, and label any placeholder data as an example. Vanity-metric guidance was not found in sources; remaining anti-patterns are my judgement.

### Cited Findings
- Diagnose empty-state cause: broken integration, filter that excludes everything, and brand-new account all look like "no data" and need different messages; first-run sample chart should be labelled "Example" with a clear connect/next-step button — [DEV: refactoring three empty states](https://dev.to/137foundry/how-we-refactored-three-empty-states-out-of-a-production-dashboard-4gef) (single practitioner post)
- Inaccurate system-status messages in empty states are particularly harmful — [NN/g: empty state interface design](https://nngroup.com/articles/empty-state-interface-design) (via search summary)
- Each empty state should offer one primary next step; in compact containers (cards/widgets) use a small left-aligned blank state — [Kompassify](https://kompassify.com/blog/empty-states-guide); [Genesys Spark blank state](https://spark.genesys.com/latest/components/feedback/blank-state/usage-TtzBv2g0); [Carbon empty states](https://carbondesignsystem.com/patterns/empty-states-pattern/)
- Stripe labels Home figures as estimates and notes what is excluded from gross volume (honest data caveats) — [Stripe support](https://support.stripe.com/questions/dashboard-home-charts-overview)
- Sparklines show shape, not numbers — [Stripe Apps](https://docs.stripe.com/stripe-apps/patterns/chart-layout)
- Accessibility: WCAG 1.1.1 requires a text alternative for charts; a short summary plus a nearby data table is the common approach; sparklines: short `aria-label`/`role="img"` names the chart but does not convey values, so pair with text or table (component-doc practice, not a formal WCAG rule) — [GOV.UK Accessibility blog](https://accessibility.blog.gov.uk/2023/04/13/text-descriptions-for-data-visualisations/); [Niagara College](https://accessibilityhub.niagaracollege.ca/articles/websites/charts-and-graphs/); [Tabler sparkline](https://docs.tabler.io/ui/components/sparkline); [Lily DS sparkline](https://lilydesignsystem.github.io/components/sparkline/)

### Inferences
Avoid:
- Hard-coded or random sample numbers, fake sparklines, "+12%" with no baseline. Zero data = "0" with an empty-state line; fewer than N points = no sparkline, show "Not enough data yet".
- Showing all-time totals without period/comparison; vanity counts (page views, total signups) above actionable ones (pending payments, waiver gaps, capacity).
- Charts without table/text equivalent, colour-only category encoding (use legend + pattern/labels), pie charts for time series.
- Identical empty state for new-account vs filtered-out vs error.
- Modal stacks for editing a registrant; use a drawer with URL state.
- Real-time claims without a "last updated" stamp.
- Dark-only styling (project prefers light): design light first, warm-neutral gray like Linear's rationale, then derive dark tokens; keep `prefers-color-scheme` optional.
- Sample numbers in screenshots/demo mode without an "Example" label.

### Gaps
- No source found on vanity-metric avoidance, KPI card design, or sample-data policy beyond the DEV post.
- No sourced contrast ratios, focus-ring specs or keyboard-shortcut conventions (WCAG 2.2 AA values like 4.5:1 text contrast are well-known but I did not fetch a source here).
- Bulk actions, inline editing, notification centre, role-based access models and CSV export patterns: only partially covered (Shopify bulk selection/actions; Luma staff roles; Race Roster exports). Sticky-header table specifics, Notion/Mixpanel/Fathom patterns and mobile offline-sync technical design were not researched.
