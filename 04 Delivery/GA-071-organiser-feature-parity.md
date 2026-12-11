---
id: GA-071
type: task
status: in-progress
priority: P1
owner: nitinsin (directing); Claude implementing
branch: unassigned (work is uncommitted on goathletix-frontend feat/implement-main-page-mockup)
worktree: unassigned
scope: ["goathletix-frontend/src/components/portal", "goathletix-frontend/src/components/wizard", "goathletix-frontend/src/lib/demo", "goathletix-frontend/src/app/organiser"]
acceptance: ["see below"]
depends_on: ["GA-067", "GA-070"]
related: ["01 Product/Sportifi feature inventory.md", "04 Delivery/GA-070-organiser-accounts-and-kyc-design.md"]
---

# GA-071 Organiser feature parity with Sportifi India (demo layer)

## Goal

An organiser can do in GoAthletix what they can do on Sportifi India, as a working demo (browser storage only): create and configure events, sell and manage registrations, communicate, grow and settle. Source of truth for what exists: [[01 Product/Sportifi feature inventory]] (collected 2026-12-11).

## Decisions made

| Date | Decision | By |
| --- | --- | --- |
| 2026-12-11 | Free events publish with contact details only: no PAN, no KYC review. Checked on Sportifi: a published free event exists on an account whose KYC is still pending, and the KYC page says it exists to route settlements and issue GST invoices. | owner |
| 2026-12-11 | Paid events and payouts need verification: legal name, PAN, address, bank, company details if company or trust. GST optional. (Sportifi's publish rule for paid events was not tested; we keep our gate.) | working default |

## Scope and ownership

Phases, in order. A phase is done when its rows in the inventory change from "Not built" to "Built (demo)" and it passes the §12 device checks.

| Phase | Content | Status |
| --- | --- | --- |
| 0 | Sign-up and onboarding: short sign-up, Path to verified checklist, free events without PAN, direction fixes | done, uncommitted |
| 1 | Event editor sections 5–10 (media and tabs, policies, AI-less FAQ, SEO, surveys, referral reward), per-event settings, fees and add-ons | built, uncommitted; gaps listed under Verification |
| 2 | Coupons; participants tools (filters, manual add, bulk CSV, export, announcement); cancellations; runner change requests | planned |
| 3 | Communicate and notification log; waivers; certificates; ticket design; BIB designer; forms | planned |
| 4 | Growth: referrals, affiliates, campaigns, social kit, lucky draw, feedback and insights | planned |
| 5 | Operations and money: task manager, war room, runner hub, add-on services, settlements and monthly statement, reports, API keys, integrations, audit log, branding, recycle bin | planned |
| 6 | Runner side: Race Pass (`/verify`), find ticket, cancellation and change requests from the runner | planned |

Explicitly out of scope: real payments, SMS or WhatsApp delivery, AI features (chatbot, poster generator, PAN reading), timing hardware, the locked Sportifi add-ons (Virtual Runs, Photo Management, TapTime, Sportifi Track, BIB Expo volunteer app), any migration or backend endpoint (GA-070 owns those).

Coordination: serial-only files per CLAUDE.md §10 (`globals.css`, `package.json`, `schema.prisma`) are not touched; new CSS goes in new files.

## Acceptance criteria

- [ ] Each phase's features work end to end in the demo and survive a reload.
- [ ] Every new screen is checked at 375, 768, 1440 and 1920, light and dark.
- [ ] `tsc`, eslint clean; viewport audit shows no overflow.
- [ ] The inventory's status column is updated at the end of each phase.

## Verification

| Check | Result | Evidence |
| --- | --- | --- |
| Phase 0: draft organiser reaches dashboard and can publish a free event without PAN | pass | headless run 2026-12-11: banner "You can publish free events now", Publish enabled |
| Phase 0: checklist at 1440 and 375, light and dark | pass | screenshots in session; 768 not checked |
| Phase 1: tsc, eslint | pass | 2026-12-11 |
| Phase 1: saved event keeps tabs, gallery, survey, referral values; edit route reloads them; settings toggle and custom fee persist | pass | subagent headless run, re-checked routes 200 |
| Phase 1: 768 events list, 375 dark editor | pass | screenshots 2026-12-11 |
| Phase 1: 1920, tap-target audit, guided mode with the 5 new steps, fee-name field | not checked | — |
| Phase 1 gaps | known | extras are saved but not shown on the public event page; edit works only for created events (not samples); settings kept in `eventCfg` keyed by event id |
| Phase 2 onward | not run | — |

## Handoff

None yet.
