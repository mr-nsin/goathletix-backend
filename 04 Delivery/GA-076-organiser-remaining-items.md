---
type: task
status: implemented-pending-review
tags: [delivery, organiser]
---

# GA-076 Organiser: remaining items that need no provider

Owner approved starting on 2026-12-24. Source list: [[04 Delivery/GA-072-organiser-pending-work]].

Update 2026-12-28: all items are committed and pushed, and SQL `20261229000010`-`000013` is applied. Signed-in testing is still open. Current list: `goathletix-frontend/docs/22-organiser-status.md`.

## Scope and acceptance

| # | Item | Done when | Stream |
| --- | --- | --- | --- |
| 1 | Pre-event survey answers | organiser reads and exports them per event, role gated | A |
| 2 | Post-event survey | a registrant opens a private link, answers once; organiser sees results | A |
| 3 | Public volunteer, sponsor and feedback forms `/f/<slug>` | organiser switches a form on, the public submits, organiser reads replies | A |
| 4 | Organiser page | website, socials, public contact, tagline, gallery links editable and shown on `/o/<slug>` | B |
| 5 | Find my ticket | registration ID plus the matching email or mobile returns the ticket link; a wrong pair reveals nothing | B |
| 6 | Ask the organiser | form on the event page; organiser reads and marks answered | B |
| 7 | Privacy | cookie choice banner; signed-in export of own data and a deletion request (no automatic delete) | B |
| 8 | DNS re-check | scheduled re-check of custom domains | B |
| 9 | Sample preview | `/preview/event/[id]` applies the landing config | B |

## Rules

Public endpoints are rate limited, validate with DTOs and never echo personal data. New SQL only in `supabase/pending/`,
with row level security. Everything works or says "not switched on" before the SQL runs. No email is sent.

## Out of scope

Providers (payment, email, SMS, storage), photo upload, the locked Overview, Certificates and Designs screens,
seller, coach, academy and admin.

## Verification

| Check | Result |
| --- | --- |
| Backend tsc (build config) and jest | 2026-12-24: clean, 1162 passed |
| Frontend tsc, eslint, vitest | clean, 0 errors (12 warnings), 443 passed |
| Rendered | stream A pages at four widths, both themes (stand-in data or signed out); stream B at 375 and 1440 light, find-ticket also 375 dark; organiser page and sample preview not seen |
| SQL | `20261229000010`-`000013` applied and verified over the API, 2026-12-24 |
| Signed-in screens on the live database | not run |

### Stream B (items 4 to 9), 2026-12-24

Code written, not committed. Backend jest 1162 passed, frontend vitest 443 passed, frontend tsc and eslint no errors,
backend `tsc -p tsconfig.build.json` clean (the full config still reports type errors in some spec files). Rendered check and
signed-in or live-database checks: not done (both dev servers were down). Owner SQL, not applied:
`supabase/pending/20261229000011_organiser_public_profile.sql`, `..._000012_organiser_questions.sql`, `..._000013_privacy_requests.sql`.

Stream A (items 1 to 3) built. Owner SQL: `20261229000010_surveys_public_forms.sql`. Survey links of cancelled tickets are refused and the new tables are in `common/schema-check.ts`. `/o/<slug>` seen at 375 and 1440 light; the sample preview needs an event saved in the browser and was not seen with one.
