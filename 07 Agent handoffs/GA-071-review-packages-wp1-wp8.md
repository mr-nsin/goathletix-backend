---
type: handoff
task: GA-071
date: 2026-12-18
agents: general-purpose subagents (WP1, WP2+3, WP4, WP5, WP6, WP7+8), events-api, discovery-ui
---

# GA-071 handoff: review packages WP1 to WP8

## Changed paths
- Backend: `src/registrations/` (sale-rules, lifecycle, abuse limits, show-if), `src/organiser/` (permissions, team invitations, event lifecycle, reports, event-day, verification), `src/events/events.service.ts`, `src/staff/`, `src/common/throttle/`.
- Frontend: `src/lib/organiser/` (session, me, apply, permissions, reports, eventPageApi, liveEventSave), `src/lib/eventday/`, `src/components/portal/` (PortalShell, HubSidebar, OrganiserSwitcher, live/*), `src/components/checkout/`, `src/components/organiser-landing/`, `src/app/organisers/accept-invite`.
- SQL: `supabase/pending/20261216000001` to `20261218000006` (all applied by the owner, verified read-only 2026-12-18). Not applied: `supabase/manual/20261211000042_FINAL_clear_plaintext_pan.sql`.

## Commands run (real results)
- Backend `npm test`: 35 suites, 515 tests passed. `npx tsc -p tsconfig.build.json --noEmit`: clean. eslint on touched folders: clean.
- Frontend `npm test`: 23 files, 255 tests passed. `npx tsc --noEmit`: clean outside `.next`. `npx eslint src`: 0 errors, 10 warnings.
- Live database (read-only, service role through the proxy): every pending SQL object returned 200 or exists in the API schema.
- `npm run build`: last run 2026-12-16 (passed, before WP1 to WP8). Not run on the final tree.
- `npm run audit:viewports`: last run 2026-12-16 (0 overflow). Not run on the final tree.

## Widths and themes
Checked earlier on the 2026-12-16 tree only: 375 and 1440 for the check-in desk and certificate page, dark and light. `not checked` for everything built since: 375, 768, 1440, 1920, light and dark.

## Risks
- No signed-in run of any live screen (no Supabase URL or anon key in the frontend `.env.local`).
- PostgREST embeds used by reports and lifecycle code are tested only against mocks.
- Permission tables are duplicated in backend and frontend and kept in step by hand.
- In-memory rate limits reset on restart; `TRUST_PROXY` must be set behind a proxy.
- Platform fee, tax and settlement deductions need accountant input.
