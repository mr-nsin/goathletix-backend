---
type: delivery
status: design
date: 2026-12-01
related: ["04 Delivery/Remaining work by role.md", "03 Decisions/ADR-010-separate-accounts-per-role.md", "04 Delivery/GA-069-organiser-dashboard-m15-fixes.md"]
tags: [delivery, organiser, kyc, auth, design]
---

# GA-070: organiser accounts and KYC, design (F-02) and F-04 status

Design only. No migration written or applied yet.

## F-04: registrations migration is already applied

Checked the live project (`udisfwrnlfhyusfgmyde`) read-only on 2026-12-01:

| Check | Result |
|---|---|
| `schema_migrations` latest version | `20261112000027` |
| `participants`, `registration_answers` | exist |
| `orders.buyer_name`, `buyer_email`, `idempotency_key` | exist |
| `create_registration` function | exists |
| rows in `orders`, `tickets` | 0, 0 |

Not done: a live smoke test of `POST /registrations`. It would write rows to the live database. Run it against a Supabase branch or after the first test event exists.

## F-02: most of the schema already exists

The Remaining-work note said there were no roles or KYC tables. That was wrong. The live database has:

| Need | Already there | Where |
|---|---|---|
| Platform staff roles | `user_roles` (admin, editor, moderator), `has_role()`, `is_staff_session()` | 0013 |
| Organiser accounts | `organizers` (35 rows), `organizer_members` (owner, admin, member; pending, active, left, removed) | 0013 |
| Organiser KYC | `organizer_private`: legal name, business type, GSTIN, PAN, address, `kyc_status`, payout provider and account id, agreement version | 0022 |
| KYC guard | `guard_seller_kyc()` reused: a user can only set `submitted`; only staff can set `verified` or attach a payout account | 0021, 0022 |
| RLS | members read membership; organiser admins manage their own KYC row | 0013, 0022 |

`organizer_members` has 0 rows and `user_roles` has 0 rows, so nobody can act as an organiser today.

## What is missing (migration 0028 and backend)

1. **Self-serve organiser creation.** There is no insert policy on `organizers`, and a user may only create a `pending` membership. A new organiser needs one atomic step. Add a `SECURITY DEFINER` function `create_organizer_application(p_name, p_contact_email, p_contact_phone, p_city, p_state, p_legal_name, p_business_type, p_pan, p_gstin, p_address)`:
   - inserts `organizers` (unverified, `claimed_at = now()`),
   - inserts `organizer_members` (`owner`, `active`) for `auth.uid()`,
   - inserts `organizer_private` with `kyc_status = 'submitted'`,
   - returns the organiser id.
   It must reject a user who already owns one (until decision D3 settles one-email-many-roles).
2. **KYC documents.** `organizer_kyc_documents (id, organizer_id, doc_type, storage_path, status, reviewed_by, reviewed_at, review_note)` with `doc_type` in `pan`, `gst_certificate`, `bank_proof`, `id_proof`, `event_permission`. Private Storage bucket, owner read and insert, staff review. Needs F-06 buckets.
3. **Bank details.** Do not store account numbers. Keep the seller pattern: provider account id and masked last four only. Collect the number in the provider's form (D4 decides the provider). Until then use `payout_provider = 'manual'` and hold the details with staff.
4. **Review trail.** `kyc_events (organizer_id, from_status, to_status, actor, note, at)`, written by a trigger on `organizer_private`.
5. **Publish gate** (needs decision, see below). Trigger on `events`: block `publication_status = 'published'` when `price > 0` and the organiser's `kyc_status <> 'verified'`.
6. **Backend.** `OrganiserGuard` in NestJS: valid Supabase JWT, plus an active `organizer_members` row with role `owner` or `admin` for the organiser in the route. Expose `GET /organiser/me` (organisers, role, `kyc_status`) and `POST /organiser/applications`. Specs for the guard.

## Does organiser onboarding need KYC?

Short answer: yes for anyone who is paid out, and no for a free listing.

| Platform | What it asks organisers for | Source |
|---|---|---|
| India Running | Legal name, registered or principal address, contact details, PAN, bank account for settlement, ID of authorised signatories. GST not listed. Organiser must be 18 or older. | [organiser terms](https://organiser.indiarunning.com/tnc) |
| Townscript | One-time KYC before or after creating an event: PAN or Aadhaar, GST if registered, bank details. Verified in 24 to 48 hours. May ask for an event or venue permission and event-day photos. Changing details triggers re-verification. | [help article](https://support.townscript.com/support/solutions/articles/1000283037-why-is-townscript-asking-for-kyc-details-and-how-is-it-important-) |
| KonfHub | KYC only for organisers hosting events in India. Bank verification is a separate step. Both are needed before settlement. | [blog](https://blog.konfhub.com/konfhubs-secure-organizer-verification-kyc-made-easy) |
| Entryticket | GST not mandatory. PAN or a Shop Act certificate is enough. | [organiser register](https://entryticket.in/organiser-register) |

Notes on the evidence: the India Running page is its own terms of service, not the sign-up form, so the live form could ask for more. Nothing I found covers Insider or BookMyShow. Payment gateways (PayU, Razorpay) separately require the signing person's PAN, with the bank account name matching the PAN holder.

## Recommended rule

| Organiser action | Needs |
|---|---|
| Create account and a draft event | Email or phone sign-in only |
| Publish a free event | Contact details only. No PAN, no review wait. **Decided 2026-12-11** (owner; Sportifi behaves this way) |
| Publish a paid event | KYC verified: PAN, bank proof, ID of the signatory, GSTIN if registered |
| Receive payouts | Verified KYC and a linked provider account |

PAN is the common floor on every platform. GST is optional, which fits small clubs and run groups.

## Decisions needed from the owner

- ~~Free event before review~~ decided 2026-12-11: free events publish on contact details alone. Open: whether a paid event may publish before KYC (as a draft with settlements held) or only after.
- D3: can one email hold an organiser and a seller account? The function in item 1 depends on it.
- D4: payment provider. It decides how bank details are collected.

## Order of work

1. Write 0028 (items 1, 2, 4, 5) and mirror it in `schema.prisma`. Review with `database-reviewer`.
2. Apply it on a Supabase branch first, then to the live project.
3. `OrganiserGuard` and `/organiser/me`, with specs.
4. Wire the sign-up wizard to `POST /organiser/applications` (frontend, O-02).
