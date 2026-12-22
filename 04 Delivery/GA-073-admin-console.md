---
type: task
status: planned
owner: platform-admin
tags: [ga-073, admin, staff, kyc, moderation]
created: 2026-12-22
---

# GA-073 — Platform admin console

One dashboard for GoAthletix staff to see and act on everything: events, organisers, sellers,
coaches and academies. Today staff have only a KYC review screen. This note records what exists,
what the console should cover, and the order to build it.

## What exists today (verified in code, 2026-12-22)

| Piece | Where | Behaviour |
| --- | --- | --- |
| Staff allowlist | `STAFF_USER_IDS` env, read by `PlatformStaffGuard` (`src/staff/platform-staff.guard.ts`) | Comma-separated Supabase auth user UUIDs. Parsed once when the backend starts, so a change needs a backend restart. Unset, empty or malformed entries yield nobody (fails closed). Anyone else gets 403 "Platform staff only". |
| Guard order | `@UseGuards(SupabaseAuthGuard, PlatformStaffGuard)` | The token is checked first, then the id against the allowlist. |
| Organiser KYC routes | `StaffKycController`, `/staff/organisers` | List, review, approve, reject, request more info, reveal PAN. Mutations are `@Audited()`. |
| Two-person PAN rule | `StaffPanRevealController`, `/staff/kyc` | Staff A requests a reveal with a reason. A **different** staff member B approves. A may then reveal once, within 10 minutes (`PAN_APPROVAL_WINDOW_MS`). The same person cannot approve their own request. |
| Frontend (today; to be folded into the admin console, see Decision 2026-12-22) | `src/app/staff/kyc`, `LiveStaffKyc.tsx`, `staffApi.ts` | Calls `/staff` with the user's own Supabase token. There is no frontend allowlist: the API's 403 is the gate. Error text is scrubbed of anything shaped like a PAN. |

**Consequence for setup:** the dual-control PAN reveal can only complete if `STAFF_USER_IDS` holds
**at least two different** staff accounts. With one id a staff member can request but never approve.
(If table `kyc_pan_reveal_requests` were missing, the service would fall back to a single-staff reveal;
the table is applied and verified as of 2026-12-21, so the two-person rule is enforced.)

## Scope of the console

| Area | What staff see and do | Notes |
| --- | --- | --- |
| Overview | Counts and trends: events live/draft, registrations, GMV, new organisers/sellers/coaches/academies per week, KYC queue size | Read-only aggregates |
| Organisers | List, KYC status, bank/PAN review (exists), suspend/reinstate, notes | Reuse the existing KYC screens |
| Events | Search every event, status, organiser, registrations; unpublish or flag an event; see cancellation reason | Staff-only override, always audited |
| Sellers | Approval queue, listings, payouts status | Depends on the seller dashboard (not built) |
| Coaches | Profile approval, trainings, reports | Depends on the coach dashboard; ADR-008 proposed |
| Academies | Approval, staff, batches | Depends on the academy dashboard (not built) |
| Moderation | Reviews and reports queue, remove with reason | Event reviews exist (GA-060/061) |
| Audit | Cross-organiser audit log, filter by actor/action | Organiser-scoped audit exists; add a staff view |
| Staff | Who is staff, who approved what | Allowlist stays in env until a staff table is justified (ADR) |

## Rules

- Every staff route sits behind `SupabaseAuthGuard` + `PlatformStaffGuard`, is registered in the route matrix as staff, and mutations are audited.
- Staff reads must never return plaintext PAN, bank numbers or participant emails in bulk. Aggregates only, except the existing dual-control reveal.
- No staff action touches money. Refunds and payouts wait for a payment provider.
- Staff overrides (unpublish, suspend) need a written reason stored with the audit row.

## Build order

1. Overview counts and the Organisers list (reads only).
2. Events search and unpublish with reason.
3. Cross-organiser audit view.
4. Sellers / Coaches / Academies queues, as each of those dashboards lands.
5. Moderation queue.

## Open decisions for the owner

- Which staff accounts go in `STAFF_USER_IDS` (needs two or more).
- Keep the allowlist in env, or move to a `platform_staff` table with roles (support, finance, admin)?
- Does staff need an "impersonate organiser (read-only)" view? Recommended: no, until a need is proven.

## Out of scope

Seller, coach and academy dashboards themselves (separate tasks); payments; email/WhatsApp providers.

## Decision 2026-12-22 (owner): one admin dashboard, no separate staff pages

- There is **no standalone `/staff/kyc` screen** in the target design. Organiser KYC review and PAN approval
  (request, second-person approve, reveal) are a section **inside the admin dashboard** (Organisers), next to
  events, sellers, coaches, academies, audit and staff.
- Single entry: `/admin`. Sections: Overview, Organisers (KYC queue and approvals), Events, Sellers, Coaches,
  Academies, Audit, Staff. Everything is visible from one place.
- API stays on the existing guarded `/staff/*` routes (no backend change needed for the move). Only the
  screens move: `LiveStaffKyc` becomes the Organisers section; `/staff/kyc` is then removed or redirects to `/admin/organisers`.
- Access is unchanged: `STAFF_USER_IDS` allowlist (two or more ids for the two-person PAN rule).
