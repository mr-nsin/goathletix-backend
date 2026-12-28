---
type: board
status: active
tags: [delivery, tasks]
---

# Task board

Tasks must use [[99 Templates/Task|the task template]] and be atomic enough for one focused worktree.

**Full remaining-work list by role and area: [[04 Delivery/Remaining work by role|Remaining work by role]]** (owner decisions, foundations, main-page links, participant, organiser, seller, coach, admin, build order).

Reference: [[04 Delivery/Issue register|Issue register]] catalogues all 44 open issues (6 blockers)
with GA cross-references. [[01 Product/Feature status and gaps|Feature status and gaps]] holds the
PRD-vs-code comparison (13 P0 features: 0 built, 6 partial, 7 not built).

**Organiser dashboard (2026-12-28):** built and pushed; seven half-built items, signed-in testing, two locked screens and provider-dependent features are pending. Full list: `goathletix-frontend/docs/22-organiser-status.md`.

## Ready

> Statuses of notes older than GA-064 have not been re-checked against the code; several are likely out of date.

- [ ] [[04 Delivery/GA-018-product-reliability-and-ux-roadmap|GA-018 Product reliability and UX roadmap]] — **P0**, roadmap; split before branching. Phase 0 items are hard blockers: backend build fails, `/events` returns 500, two routes 500
- [ ] [[04 Delivery/GA-000-security-stabilization|GA-000 Security and delivery stabilization]]
- [ ] [[04 Delivery/GA-016-fixturecalendar-parity|GA-016 Reach fixturecalendar.com structural parity]] — backlog/gap analysis; split before branching. Depends on GA-002, GA-003, GA-008, GA-011

## In progress

- [ ] [[04 Delivery/GA-020-homepage-build-from-mockup|GA-020 Build the homepage from the approved mockup]] — **P0, in progress** on `feat/implement-main-page-mockup` (both repos). Homepage rebuilt on live data; migrations 0012–0022 (incl. ticketing, private events, seller approval — ADR-007) written + mirrored in schema.prisma, **not applied**. Next: apply migrations, backend visibility filter, checkout
- [ ] [[04 Delivery/GA-019-multiday-date-cutover|GA-019 Multi-day date cutover]] — **in-review, uncommitted.** Migration applied; API/DTO/seed/generators/frontend all cut over; `/events` serving 10,100 live rows. Root cause of the long-standing 500 was TLS interception, now fixed. Multi-day rendering unverified (no multi-day rows exist)
- [ ] [[04 Delivery/GA-017-searchbar-airbnb-parity|GA-017 Airbnb parity for the hero search bar]] — in-review, uncommitted. Animations unverified (pane does not composite); needs a human browser check

- [ ] [[04 Delivery/GA-069-organiser-dashboard-m15-fixes|GA-069 Organiser dashboard: own chrome, event page, create form, M15 fixes]] — **in progress, first slice shipped** (frontend `324f1cc`, 2026-11-24). Demo data only. Next: event edit, ticket editor, form builder, check-in; apply migration 0027 and wire real data
- [ ] GA-067 role dashboards and onboarding wizards (demo layer) and GA-068 partner landing pages — landed on `feat/implement-main-page-mockup`; wizards rated "not good" by the owner, rework pending. Seller, coach and academy dashboards not yet on standalone chrome

## Blocked

- [ ] —

## Done

- [x] [[04 Delivery/GA-021-age-and-search-params-on-listing-pages|GA-021]] Age and `q` filters on city and sport pages (frontend, 2026-10-16)
- [x] [[04 Delivery/GA-022-event-visibility-filter|GA-022]] Public-only filter on `/events` (backend, 2026-10-16)
- [x] [[04 Delivery/GA-023-python-requirements-manifest|GA-023]] Pinned `requirements.txt` + scripts README (2026-10-16)
- [x] [[04 Delivery/GA-028-featured-banner-rail-arrows-hover|GA-028 Featured banner, rail arrows, smooth hover]] (frontend, 2026-10-17)
- [x] [[04 Delivery/GA-029-sport-and-city-cards-v2|GA-029 Sport tiles and city cards v2]] (frontend, 2026-10-17)
- [x] [[04 Delivery/GA-030-clubs-and-guides-cards|GA-030 Clubs and guides cards]] (frontend, 2026-10-17)
- [x] [[04 Delivery/GA-031-partners-alerts-footer-flow|GA-031 Partners infographics, alerts, footer flow]] (frontend, 2026-10-17)
- [x] [[04 Delivery/GA-032-club-academy-listing-research|GA-032 Club and academy listing research]] (docs, 2026-10-17)
- [x] [[04 Delivery/GA-033-event-card-comment-and-rating|GA-033 Comment action and ratings back on event cards]] (frontend, 2026-10-17)
- [x] [[04 Delivery/GA-034-partners-section-redesign-v2|GA-034 Partners circle stepper and redesign]] (frontend, 2026-10-17)
- [x] [[04 Delivery/GA-035-event-card-info-comment-rating|GA-035 Event card info design, Comment, rating slot]] (frontend, 2026-10-17)
- [x] [[04 Delivery/GA-036-sport-gear-city-cards-v3|GA-036 Static sport tiles, gear cards v2, city cards]] (frontend, 2026-10-17)
- [x] [[04 Delivery/GA-037-clubs-directions-and-card-system|GA-037 Club directions, guides on the type system]] (frontend, 2026-10-17)
- [x] [[04 Delivery/GA-038-partners-width-and-page-flow|GA-038 Partners width, athlete strip, page flow]] (frontend, 2026-10-17)
- [x] [[04 Delivery/GA-039-finish-line-section-with-alerts|GA-039 One finish-line section with alerts (Email or WhatsApp)]] (frontend, 2026-10-17)
- [ ] [[04 Delivery/GA-074-event-landing-pages-and-custom-domains|GA-074 Landing pages and custom domains]] (all phases built and pushed 2026-12-23; open: hosting and certificate provider, signed-in testing)
- [ ] [[04 Delivery/GA-073-admin-console|GA-073 Platform admin console, KYC review folded in, no separate /staff pages]] (planned 2026-12-22)
- [ ] [[04 Delivery/GA-076-organiser-remaining-items|GA-076 Organiser remaining items]] (built and pushed 2026-12-24; open: signed-in testing)
- [ ] [[04 Delivery/GA-075-seller-dashboard|GA-075 Seller dashboard]] (phase 1 built and pushed 2026-12-23, SQL applied; paused until organiser work is finished)
- [ ] [[04 Delivery/GA-071-organiser-feature-parity|GA-071 Organiser feature parity with Sportifi (demo layer)]] (frontend, phase 0 done, phase 1 next, 2026-12-11)
