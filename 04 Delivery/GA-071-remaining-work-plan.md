---
task: GA-071
title: Remaining organiser work plan (2026-12-16)
status: waves 1 to 3 and review packages WP1 to WP8 built and pushed; awaiting signed-in testing
---

# GA-071 remaining work plan

Source: `goathletix-frontend/docs/22-organiser-status.md` "Pending". The code wins over this note. Nothing here is applied to the live database: new SQL goes to `supabase/pending/`, never `supabase/migrations/`, because the Supabase integration may auto-run that folder on push.

## Waves

| Wave | Item | Repo | Owner area | Status |
| --- | --- | --- | --- | --- |
| 1 | Audit-log read endpoint, ticket-type edit endpoint, rate limiting (throttler) on public routes | backend | `src/organiser/audit/`, `ticket-types/`, `package.json`, throttler config | built, untested live |
| 1 | Manual add, CSV import and export of participants; team members (list, invite, change role, remove) | backend | `src/organiser/participants-admin/`, `team/` | built, untested live |
| 1 | Staff identification (env allowlist, no migration) and KYC review endpoints (approve, reject, read PAN with reason) | backend | `src/staff/` | built, untested live |
| 1 | Public certificate verify page and unsubscribe page; frontend test runner with tests for `judgeScan`, `parseQr`, `mark` | frontend | `src/app/(public)/...`, test config | built, untested live |
| 1 | Live event workspace at `/organiser/events/[id]` | frontend | `src/app/organiser/events/[id]`, workspace components | built, untested live |
| 2 | Screens: audit log, coupon redemptions, ticket types edit, add and import participants, team and roles, staff review | frontend | `components/portal/live/*` | built, untested live |
| 2 | Check-in desk uses the backend for live accounts; real saved answers in participant drawer | frontend + backend | check-in, participants | built, untested live |
| 3 | Phone-width and dark-mode pass of check-in screens; viewport audit; full build; handoff and vault updates | frontend | QA | build done; audit not run on the combined tree |

## Blocked on the owner (not built, listed so nothing is forgotten)

- Payment provider (checkout, refunds, settlements, tax statements, add-ons).
- Email and WhatsApp provider (delivery of broadcasts, reminders, QR codes).
- File storage (branding, certificate files, KYC documents, social kit, public registration photos).
- Supabase anon key and URL in the frontend `.env.local`.
- Decision: may organisers mark an entry paid offline.
- Item-level check-in records (kit, medal, refreshment) need a new table: SQL will be drafted in `supabase/pending/` for review.
- Run `supabase/manual/20261211000042_FINAL_clear_plaintext_pan.sql` only after Vault decryption is verified and a backup exists.

## 2026-12-18: review work packages

WP1 to WP8 of `GA-071-organiser-dashboard-critical-review.md` are built, tested and pushed (see `memory-bank/activeContext.md`). All `supabase/pending/` SQL is applied and verified. Next: WP9 to WP12.
