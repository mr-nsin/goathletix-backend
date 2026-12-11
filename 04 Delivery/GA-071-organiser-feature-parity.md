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
| 2026-12-11 | The organiser product serves every sport, not only marathons. Sportifi is running-centric, so every feature is built sport-neutral: participant/athlete (not runner), event (not race), category/division (not distance), optional team name and roster, BIB only as an optional participant number. Phases 0 and 1 and the Sportifi-derived inventory still carry running wording and need a neutral-wording pass. | owner |
| 2026-12-11 | Coupon codes are unique per organiser (not platform-wide). PAN is encrypted at rest (Supabase Vault recommended; app-level AES-GCM fallback). Payouts require full KYC; the lite check only gates publishing paid events. | owner |
| 2026-12-11 | Paid events and payouts need verification: legal name, PAN, address, bank, company details if company or trust. GST optional. (Sportifi's publish rule for paid events was not tested; we keep our gate.) | working default |

## Scope and ownership

Phases, in order. A phase is done when its rows in the inventory change from "Not built" to "Built (demo)" and it passes the §12 device checks.

| Phase | Content | Status |
| --- | --- | --- |
| 0 | Sign-up and onboarding: short sign-up, Path to verified checklist, free events without PAN, direction fixes | done, uncommitted |
| 1 | Event editor sections 5–10 (media and tabs, policies, AI-less FAQ, SEO, surveys, referral reward), per-event settings, fees and add-ons | built, uncommitted; gaps listed under Verification |
| 2 | Coupons; participants tools (filters, manual add, bulk CSV, export, announcement); cancellations; participant change requests | built (sport-neutral), uncommitted; gaps under Verification |
| 3 | Communicate and notification log; waivers; certificates; ticket design; participant-number designer; custom forms; sport-neutral wording pass | built, uncommitted; gaps under Verification |
| 4 | Dashboard sections (grouped nav, overview cards); growth: referrals, affiliates, campaigns, social kit, lucky draw, feedback and insights | planned |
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
| Phase 2: tsc clean; audit at 375/768/1440/1920 on coupons, registrations, event workspace, account: overflow 0, tiny controls 0; flows clicked (duplicate code, CSV import, cancel, approve change) | pass | 2026-12-11 |
| Phase 2: checkout coupon end to end, dark at 768/1440/1920, import dialog at 375, coupons page at 1440/1920 | not checked | backend down; sample events use external ticketing |
| Phase 2 gaps | known | event-scoped coupons do not match checkout event ids; coupon test box ignores usage limits; dashboard counters static; price-change requests not built |
| Phase 3: tsc clean; viewport audit on 5 new routes plus event workspace at 375/768/1440/1920: overflow 0, tiny controls 0; flows clicked (send message, add and reorder form question, create waiver, number assignment) | pass | 2026-12-11 |
| Phase 3: dark at 768/1440/1920, dark on Communicate/Waivers/Forms, Forms preview, answers dialog, npm run build | not checked | — |
| Phase 3 gaps | known | nothing delivered/signed/issued (simulated); form answers are generated samples; waivers, forms and ticket design not yet on the public event page or checkout; logo stored as data URL (150 KB cap); templated log subject can show raw merge field |
| Phase 4 onward | not run | — |

## Handoff

None yet.
