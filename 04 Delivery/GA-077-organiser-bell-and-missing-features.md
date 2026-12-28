---
type: task
status: awaiting-testing
updated: 2026-12-28
tags: [delivery, organiser]
---

# GA-077 Header notification bell and missing organiser features

Requested by the owner on 2026-12-28. Source list: `goathletix-frontend/docs/22-organiser-status.md`.

## Scope and acceptance

| # | Item | Done when | Stream | SQL prefix |
|---|---|---|---|---|
| 1 | Header notification bell | A signed-in organiser sees real items (new entries, questions, waitlist, change requests, form replies) with unread count and mark as read; demo keeps sample items | A | 2026123000000x |
| 2 | Help request form | Organiser sends a request and sees its status | A | |
| 3 | Event change history | Per event: who changed what and when | A | |
| 4 | Custom event link | Live event form sets a unique slug; public page opens at it | B | 2026123000001x |
| 5 | Venue map picker | Pin placed on a map saves coordinates and shows on the public page | B | |
| 6 | Course builder | Draw a route, see distance, save, show on the public page | B | |
| 7 | Waiver signing at the desk | Staff record a signature for a participant, including a guardian signing on their behalf | C | 2026123000002x |
| 8 | Group and member discounts | Organiser sets rules; the server calculates the price | C | |
| 9 | Virtual runs | Participant submits an activity; organiser approves; approved times become results | C | |
| 10 | Website embed | Copyable snippet showing an event with a register button on another site | D | 2026123000003x |
| 11 | Outgoing webhooks | Organiser adds an HTTPS address; signed deliveries, log, test send; private addresses refused | D | |
| 12 | Multi-event series | Group events into a series, shown on public pages | D | |
| 13 | Race photos | Organiser adds gallery and photo links, optionally by BIB; public page shows them. Uploads wait for file storage | D | |

## Rules

- Locked screens (Overview, Certificates, Designs) are not touched.
- New SQL only in `supabase/pending/`, idempotent, RLS on every new table. The owner applies it. Code must degrade calmly until then.
- Every organiser route is owner-scoped and listed in the route and isolation tests.
- No new packages. No providers, so nothing is sent by email or message.

## Out of scope

Payments, email, WhatsApp, SMS, file uploads, Google search statistics, Townscript import.

## Verification

| Check | Result |
|---|---|
| Backend tests and build | 1270 passed, type check clean, 2026-12-28 |
| Frontend tests and type check | 467 passed, type check clean, 2026-12-28 |
| Widths 375, 768, 1440, 1920, light and dark | partial: new hub pages 375 and 1440 light (demo account); map picker, builder and course map 375 light and 1440 dark; rest not checked |
| SQL applied | tables and columns verified 2026-12-28; triggers not verified |
| Signed-in testing | owner |
