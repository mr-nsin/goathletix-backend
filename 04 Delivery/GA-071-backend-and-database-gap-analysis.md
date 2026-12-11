---
id: GA-071-backend
type: delivery
status: migrations drafted, NOT applied
date: 2026-12-11
related: ["04 Delivery/GA-071-organiser-feature-parity.md", "04 Delivery/GA-070-organiser-accounts-and-kyc-design.md", "01 Product/Sportifi feature inventory.md"]
tags: [delivery, organiser, schema, migrations, gap-analysis]
---

# GA-071 backend and database gap analysis

Scope: what the localStorage organiser demo (`ga.demo.v1`) needs from Supabase and NestJS to become real. Read from the frontend: `lib/demo/types.ts`, `store.ts`, `organiserOps.ts`, `organiserTools.ts`, `eventExtras.ts`, `wizards/organiser.ts`. Read from the backend: migrations 0000 to 0029, `src/organiser`, `src/registrations`, `src/auth`, `src/events`.

**Status: thirteen migration files (0030 to 0042) and the Prisma mirror are written and syntax-checked. Nothing has been applied to any database.** No Prisma migrate or db push was run.

**Owner decisions recorded 2026-12-11:**

| Q | Decision | Where it landed |
| --- | --- | --- |
| Q3 | Coupon codes are unique **per organiser**, not platform-wide. | 0040 replaces the index `coupons_code_key` (the single authorised DROP); checkout resolves codes with `resolve_coupon(event, code)` |
| Q7 | **Encrypt the PAN now** (Supabase Vault). **Payouts require full KYC**, not the lite check. | 0041 (Vault, `get_organizer_pan`, `organizer_can_receive_payouts`, payout trigger), 0042 FINAL (clears plaintext, run last and only after verifying) |

## 1. What exists today (so we do not rebuild it)

| Area | Already in the database | Already an endpoint |
| --- | --- | --- |
| Organisers and membership | `organizers`, `organizer_members` (owner, admin, member), `organizer_private` (legal name, PAN, GSTIN, address, `kyc_status`), `is_organizer_admin()` (0013, 0022) | `GET /organiser/me`, `POST /organiser/applications` (guard: Supabase JWT plus active membership) |
| KYC trail (0028, 0029) | `organizer_kyc_documents`, `organizer_kyc_events`, `lite_verified_at`, paid-event publish gate. **Live status of 0028 and 0029 is not confirmed in the vault** (GA-070 only records 0027 as applied). | none beyond the two above |
| Ticketing | `event_categories` (ticket types), `event_waves`, `event_form_fields`, `orders`, `tickets`, `payments`, `refunds`, `event_staff`, `event_invites` (0014, 0021, 0022) | none |
| Registrations (0027, applied per GA-070) | `participants`, `registration_answers`, `create_registration()`, `search_participants()` | `POST /registrations` |
| Coupons | `coupons` (seller and organiser scope, event scope), `coupon_redemptions` (0021, 0022) | none |
| Communications | `organizer_broadcasts` (0022), `notifications` (0018) | none |
| Money | `organizer_payouts`, `organizer_payout_items` (0022) | none |
| Phase 4 and 5 stubs (0025) | `api_keys`, `affiliates`, `event_referral_goals`: RLS on, **no policies**, so reachable only through the service role | none |
| Event page content | `event_faqs`, `event_media`, `event_documents`, `events.waiver_text/version`, `events.refund_policy`, `events.venue_notes`, `events.fee_paid_by`, `platform_fee_pct` | `/events/:id/details` (read only) |

## 2. Gap analysis by feature group

Legend for "Backend needed": **None** = pure UI, **DB** = tables only (browser could use the Supabase client under RLS, but we route through the API anyway), **DB + API** = tables and endpoints.

### 2.1 Sign-up, verification and KYC (Phase 0)

| Feature | What the demo stores | Existing table or endpoint | Needed change | Backend needed | Phase |
| --- | --- | --- | --- | --- | --- |
| Short sign-up (name, type, phone, sports) | `roles.organiser.profile` | `POST /organiser/applications`, `organizers.sport_types`, `contact_*` | `organizer_details` holds declared type, event types, events organised, events per year (0030) | DB + API (extend DTO) | 0 |
| Path-to-verified: identity | contact name, mobile, email | `organizers.contact_*` | none | existing | 0 |
| PAN and legal name | `pan` (masked in UI), `legalName`, file name only | `organizer_private.pan`, `legal_name` | `pan_last4` stored column (0030); PAN encrypted in Vault, `pan_secret_id`, `set_organizer_pan`, `get_organizer_pan` (0041); plaintext cleared by 0042; see R1 | DB + API | 0 |
| Registered address | `addr1..pincode` | `organizer_private.registered_address` jsonb | none | API only | 0 |
| Bank account | holder, bank, account number (masked), IFSC, UPI | none (0022 holds only `payout_account_id`) | `organizer_bank_accounts`: last four digits and provider reference only (0030) | DB + API | 0 |
| Company details | `regNo`, `signatory`, `designation` | none | `organizer_details` (0030) | DB + API | 0 |
| GST | `gstin`, `gstName` | `organizer_private.gstin` | `gst_legal_name` column (0030) | DB + API | 0 |
| Document upload (PAN photo) | file name only | `organizer_kyc_documents` (0028) | private Storage bucket (not a migration) | API + Storage | 0 |
| Readiness ticks (freeReady, paidReady) | computed in `readiness()` | `organizer_private.kyc_status`, `lite_verified_at` | compute server-side from rows, never trust the client | API | 0 |
| Payout eligibility (new) | none | `kyc_status`, `kyc_verified_at` | `kyc_reviewed_by` (staff-only), `organizer_can_receive_payouts()` and a trigger on `organizer_payouts` (0041). The lite check never unlocks payouts. | DB + API | 5 |
| Free events publish without PAN | gating in UI | 0029 gate only blocks `price_min_inr > 0` | none | existing | 0 |

### 2.2 Event editor, settings, fees (Phase 1)

| Feature | What the demo stores | Existing | Needed change | Backend needed | Phase |
| --- | --- | --- | --- | --- | --- |
| Gallery, YouTube | `eventCfg.gallery/youtube` | `event_media`, `events.youtube_url` | none | API | 1 |
| Instagram reels | `reels` | none | store as `event_media` rows of kind video, or defer (open question Q9) | API | 1 |
| Custom tabs | `tabs` JSON | none | `event_custom_tabs` (0031) | DB + API | 1 |
| FAQs | `faqs` JSON | `event_faqs` | none | API | 1 |
| Support phone and email | strings | `events.contact_phone/email` | none | API | 1 |
| SEO (title, description, keywords, noindex, pixel, share image) | strings | `events.social_share_image_url` | `events.seo_title/description/keywords/noindex/meta_pixel_id` (0031) | DB + API | 1 |
| Pre and post survey questions | `preSurvey/postSurvey` JSON | none | `event_surveys` (0031). Answers deferred. | DB + API | 1 |
| Referral reward | `referFriends`, `referReward` | `event_referral_goals` (0025, no policies) | none now; API maps the text to a goal row | API | 1 |
| Directions, news and results links | strings | `events.venue_notes`, `results_url` | `events.news_url` (0031) | DB + API | 1 |
| Per-event settings (16 toggles) | `eventCfg.<key>=yes/no` | none | `event_settings` (0031) incl. `cancellation_rules` | DB + API | 1 |
| Absorb fees | `feeAbsorb` | `events.fee_paid_by` | none | API | 1 |
| Custom fees and add-ons | `customFees`, `addons` JSON | none | `event_fee_items` (0031). Charging them on an order needs order lines (deferred, Q8). | DB + API | 1 |
| Platform fee 7 percent, GST 18 percent | constants | `events.platform_fee_pct` | real rates come from the payment agreement | config | 1 |
| Event edit for sample events | n/a | n/a | n/a | None (demo artefact) | 1 |

### 2.3 Coupons (Phase 2)

| Feature | What the demo stores | Existing | Needed change | Backend needed | Phase |
| --- | --- | --- | --- | --- | --- |
| Code, percent or flat, value | `Coupon.kind/value` | `coupons.discount_type/value` | none | API | 2 |
| Max uses, used count | `maxUses` (0 = unlimited), `used` | `usage_limit`, `used_count` | none | API | 2 |
| Per buyer limit | `perUser` (0 = unlimited) | `per_user_limit` NOT NULL | made nullable (0032) | DB | 2 |
| Valid from and to | date strings | `starts_at`, `ends_at` | API converts a date to start and end of day, India time | API | 2 |
| One event or all | `eventId` | `event_id`, `organizer_id` | guard trigger keeps event inside the organiser (0032) | DB | 2 |
| Specific tickets | `tickets: string[]` (names) | none | `coupon_categories` (0032) | DB + API | 2 |
| Active toggle | `active` | `is_active` | none | API | 2 |
| Auto-applied code, description | none (Sportifi has it) | none | `auto_apply`, `description` (0032) | DB | 2 |
| Redeem at checkout, guest buyers | `usedBy[email]` | `coupon_redemptions.user_id` NOT NULL | nullable user, `buyer_email`, `event_id`, `redeem_coupon()` row-locked (0032) | DB + API | 2 |
| Test box | `applyCoupon()` pure function | n/a | keep the pure function for the UI preview, but checkout must call the API | None for the box | 2 |
| Code uniqueness | n/a | `coupons_code_key` on `upper(code)` was global | **decided Q3**: per organiser (also per seller, and among platform-wide coupons); 0040 swaps the index; `resolve_coupon(event, code)` for checkout; `redeem_coupon` also checks the organiser | DB + API | 2 |

### 2.4 Participants, registrations, cancellations, change requests (Phase 2)

| Feature | What the demo stores | Existing | Needed change | Backend needed | Phase |
| --- | --- | --- | --- | --- | --- |
| Participant list, filters, search | `Participant[]` | `participants`, `tickets`, `search_participants()` | none | API (list, filter, paging) | 2 |
| Ticket name | `ticket` | `tickets.category_id` -> `event_categories` | none | API | 2 |
| Category or division ("Masters 40+", "Men's Doubles") | `category` | none (ticket type is not a division) | `event_divisions`, `tickets.division_id` (0033) | DB + API | 2 |
| Team name, size, roster | `team`, `teamSize` | `tickets.team_name` (0023) | `tickets.team_size`, `ticket_roster_members` (0033) | DB + API | 2 |
| Participant number (optional) | `bib` | `tickets.bib_number`, unique per event | none; stays optional | API | 2 |
| City | `city` | none | `participants.city` (0033) | DB | 2 |
| Payment state paid, pending, refunded, free | `payment`, `amount` | `orders.status`, `tickets.price_inr`, `payments`, `refunds` | derive in API | API | 2 |
| Source sample, manual, import | `source` | none | `orders.source`, `payment_mode`, `offline_note`, `created_by` (0033) | DB + API | 2 |
| Manual add and bulk CSV import | `addParticipants`, `readImport` | `create_registration()` only does online orders | extend `create_registration` for source, payment mode, division, team (not in these migrations, see Q5); CSV parsing and validation stay server-side | API | 2 |
| CSV export | `exportCsv()` | none | stream from API; sanitise formula cells (already done in the demo) | API | 2 |
| Cancel and restore | `regPatch.status/cancelReason/refundNote` | `tickets.status` | `registration_cancellations`, `cancel_registration()`, `restore_registration()` (0033) | DB + API | 2 |
| Refund | `markRefunded`, `refundNote` | `payments`, `refunds` (need a provider) | provider refund call is out of scope; the row records the outcome | API | 2 |
| Change requests | `ChangeRequest` | none | `registration_change_requests`, `decide_change_request()` (0033) | DB + API | 2 |
| Price-change requests | not built in the demo | none | not modelled | deferred | 2 |
| Participant sees own requests | filtered by email | RLS by ticket holder (0033) | guests need an OTP-checked endpoint | API | 6 |
| Dashboard counters, charts | static sample | n/a | aggregate queries or views once real data exists | API | 2 |

### 2.5 Communications and notification log (Phase 3)

| Feature | What the demo stores | Existing | Needed change | Backend needed | Phase |
| --- | --- | --- | --- | --- | --- |
| Compose, audience filter, channels | `Announcement` (+ filter label) | `organizer_broadcasts` (channel enum lacks sms) | `sms` enum value (0034, run alone), `skipped_count`, `cancelled_at`, `error`, status guard (0035) | DB + API | 3 |
| Schedule and cancel | `state`, `scheduledFor` | `status`, `scheduled_at` | worker picks `scheduled` rows (index in 0035) | DB + worker | 3 |
| Notification log | same list | none | `notification_log`, 90-day `expires_at` (0035) | DB + worker | 3 |
| Do-not-contact | none | none | `message_opt_outs` (0035) | DB + API | 3 |
| Message templates and merge fields | constants `MSG_TEMPLATES`, `MERGE_FIELDS` | n/a | none | **None (pure UI)** | 3 |
| Skipped count (no email or mobile) | computed | n/a | computed server-side at send time | API | 3 |
| Real delivery (SMTP, SMS DLT, WhatsApp) | simulated | n/a | provider decision (Q6) | worker | 3 |

### 2.6 Waivers (Phase 3)

| Feature | What the demo stores | Existing | Needed change | Backend needed | Phase |
| --- | --- | --- | --- | --- | --- |
| Waiver library, required flag, minor clause, event coverage | `Waiver[]` | `events.waiver_text/version` (one per event) | `waivers`, `waiver_versions`, `waiver_events` (0036) | DB + API | 3 |
| Signed state per participant | `waiverSigned` map plus a hash-seeded default (fake) | `tickets.waiver_accepted_at` | `waiver_signatures` (append-only, text hash, IP) (0036) | DB + API | 3 |
| Coverage percent | computed | n/a | `waiver_coverage()` (0036) | API | 3 |
| Merge preview | `mergeText` | n/a | none | **None (pure UI)** | 3 |

### 2.7 Certificates, ticket design, participant numbers (Phase 3)

| Feature | What the demo stores | Existing | Needed change | Backend needed | Phase |
| --- | --- | --- | --- | --- | --- |
| Certificate templates | `CertTemplate[]`, logo as data URL | `events.certificate_template` jsonb, `tickets.certificate_url` | `certificate_templates`, `certificate_template_events`; logo as Storage path (0037) | DB + API + Storage | 3 |
| Certificate issuing | none (sample download only) | none | `certificate_issues` with a verification code (0037); rendering in API (SVG to PDF) | DB + API | 3 |
| SVG preview and sample download | `certSvg()` | n/a | none | **None (pure UI)** for the preview | 3 |
| Ticket design | `eventCfg.ticketDesign` | none | `event_ticket_designs` (0037) | DB + API | 3 |
| Participant-number scheme | `eventCfg.numbering` | none | `event_number_schemes` (0037); allocation in API, guarded by the unique index | DB + API | 3 |
| Number card preview | `numberCardSvg()` | n/a | none | **None (pure UI)** | 3 |

### 2.8 Custom registration forms (Phase 3)

| Feature | What the demo stores | Existing | Needed change | Backend needed | Phase |
| --- | --- | --- | --- | --- | --- |
| Question list (text, choice, checkbox, file, T-shirt, emergency, DOB, roster) | `Question[]` in `eventCfg` | `event_form_fields` (read policy only, no write policy) | `semantic` (dob, roster), `max_items`, `is_sensitive`, write policy, category guard (0038). Field-type CHECK deliberately not widened. | DB + API | 3 |
| Answers | generated by `sampleAnswer()` (fake) | `registration_answers` (0027) | none | API | 3 |
| Sport presets | `FORM_PRESETS`, `SEED_FORMS` | n/a | none | **None (pure UI)** | 3 |

### 2.9 Later phases (4 to 6)

| Feature | Existing | Decision | Phase |
| --- | --- | --- | --- |
| Audit log | none | **modelled** now: `organizer_audit_log`, append-only (0039), because Phases 2 and 3 already perform sensitive actions | 5 |
| API keys | `api_keys` (0025, key hash, scopes, no policies) | adequate; needs endpoints and organiser read policy | 5 |
| Affiliates | `affiliates` (0025, counters on the row, no policies) | needs a click and conversion table and attribution; not modelled | 4 |
| Referrals | `event_referral_goals` (0025) | needs sharer and redemption tables and a refund rule; not modelled | 4 |
| Campaigns (UTM short links) | none | deferred, demo shape does not exist yet | 4 |
| Lucky draw | none | deferred | 4 |
| Feedback and insights | surveys questions (0031) | answers table deferred | 4 |
| Social kit | none | **None (pure UI)** for the poster generator | 4 |
| Task manager, war room, runner hub, add-on services | none | deferred (shapes unknown). Add-on sales need order lines (Q8). | 5 |
| Settlements and monthly statement | `organizer_payouts` (0022) | tables exist; needs a payout run and a statement export, after the payment provider is chosen | 5 |
| Reports | none | views over existing tables, no new storage | 5 |
| Branding (white label) | `organizers.logo_url/cover_url` | likely columns on `organizers`; deferred | 5 |
| Recycle bin | none | `events.deleted_at` would need every public query to filter it: deferred to the events-api task | 5 |
| Integrations (CSV, Townscript import) | none | API only | 5 |
| Race Pass, find ticket, runner requests | RLS from 0033 covers signed-in holders | guests need OTP-checked endpoints | 6 |

## 3. Demo features that need no backend

| Item | Why |
| --- | --- |
| Message templates, merge fields, `mergeText`, unknown-field check | constants and a pure function; the server re-validates on send |
| Waiver, certificate, ticket and number-card previews, sample SVG downloads | rendered in the browser |
| Form presets by sport, question type catalogue | static lists |
| Coupon test box (`applyCoupon`) | preview only; checkout must still call the API |
| Readiness and checklist ticks | derived from rows the API returns |
| Seeded sample data, "Sample data" tags, hash-based fake signed state | demo artefacts, to be removed |
| Social kit poster generator (Phase 4) | client rendering |
| Event editor "edit sample events" limitation | demo artefact |

## 4. Migrations, in run order

Run one file per dashboard execution, in this order, and stop at 0041 until the decryption checks pass; 0042 is a separate, later decision. All are idempotent and written to be applied after 0027.

| # | File | Adds | Needs |
| --- | --- | --- | --- |
| 0030 | `20261211000030_organizer_verification_details.sql` | `organizer_bank_accounts`, `organizer_details`, `organizer_private.pan_last4`, `gst_legal_name` | 0013, 0022 |
| 0031 | `20261211000031_event_editor_settings_fees.sql` | `is_event_organizer_admin()`, `event_settings`, `event_fee_items`, `event_custom_tabs`, `event_surveys`, 6 SEO and link columns on `events` | 0030 not required, but run first in order |
| 0032 | `20261211000032_event_coupons.sql` | `coupon_categories`, coupon columns, nullable `per_user_limit` and `coupon_redemptions.user_id`, `redeem_coupon()` | 0031 |
| 0033 | `20261211000033_registration_extras_changes_cancellations.sql` | `event_divisions`, `ticket_roster_members`, `registration_cancellations`, `registration_change_requests`, `cancel_registration()`, `restore_registration()`, `decide_change_request()`, order, ticket and participant columns | 0027, 0031 |
| 0034 | `20261211000034_notification_channel_sms.sql` | enum value `sms` | **run alone, no transaction** |
| 0035 | `20261211000035_communications_notification_log.sql` | `notification_log`, `message_opt_outs`, broadcast columns and guard | 0033, 0034 |
| 0036 | `20261211000036_waivers_signatures.sql` | `waivers`, `waiver_versions`, `waiver_events`, `waiver_signatures`, `waiver_coverage()` | 0033 |
| 0037 | `20261211000037_certificates_and_designs.sql` | `certificate_templates`, `certificate_template_events`, `certificate_issues`, `event_ticket_designs`, `event_number_schemes` | 0031 |
| 0038 | `20261211000038_custom_registration_forms.sql` | `event_form_fields.semantic/max_items/is_sensitive`, write policy | 0031 |
| 0039 | `20261211000039_organizer_audit_log.sql` | `organizer_audit_log` | 0031 |
| 0040 | `20261211000040_coupon_codes_unique_per_organizer.sql` | per-organiser, per-seller and platform coupon-code indexes, `resolve_coupon()`; **drops the old index `coupons_code_key`** | 0032 |
| 0041 | `20261211000041_organizer_pan_vault_and_payout_gate.sql` | Vault PAN: `pan_secret_id`, triggers, `set_organizer_pan`, `get_organizer_pan` (audited), `has_organizer_pan`, backfill, column privileges; `kyc_reviewed_by`, `organizer_can_receive_payouts()`, payout trigger | 0030, 0039, **Supabase Vault enabled** |
| 0042 | `20261211000042_FINAL_clear_plaintext_pan.sql` | sets legacy plaintext `pan` to NULL. **Run last, only after the decryption checks below pass.** | 0041 verified |

New tables: 22 (bank accounts, organizer details, event settings, fee items, custom tabs, surveys, coupon categories, divisions, roster members, cancellations, change requests, notification log, opt-outs, waivers, waiver versions, waiver events, waiver signatures, certificate templates, template events, certificate issues, ticket designs, number schemes) plus the audit log, so 23 in all. Existing tables extended: `events`, `organizer_private`, `coupons`, `coupon_redemptions`, `orders`, `participants`, `tickets`, `organizer_broadcasts`, `event_form_fields`.

Conventions followed: snake_case with `@map` mirrored in Prisma; uuid ids; `timestamptz`; RLS enabled on every new table with policies in the same file; `update_modified_column()` triggers; indexes on foreign keys and common filters; records the version in `supabase_migrations.schema_migrations`.

Three deliberate style choices to know about:

1. **Policies are created only when missing** through a session-local helper (`pg_temp.ga_policy`) instead of `DROP POLICY IF EXISTS`, so no file contains a `DROP` statement. Consequence: re-running a file never changes an existing policy. To change a policy, write a new migration. Triggers use `CREATE OR REPLACE TRIGGER` (Postgres 14 or newer, which Supabase provides).
2. **Two `ALTER COLUMN ... DROP NOT NULL`** statements exist (0032: `coupons.per_user_limit`, `coupon_redemptions.user_id`), the same relaxation 0027 did for `orders.user_id`. They remove a constraint, not data.
3. **One authorised `DROP INDEX IF EXISTS coupons_code_key`** (0040, owner-approved). It is the only executable DROP in the set, and the new indexes are created before it in the same transaction. There is no `DROP TABLE`, `DROP COLUMN`, `TRUNCATE` or `DELETE` anywhere; rollback hints are comments. The only data-clearing statement is the qualified `UPDATE organizer_private SET pan = NULL ...` in 0042, guarded by a decrypt-and-compare check inside the file.

Verification done here: all thirteen files parse with `pglast` (SQL and every plpgsql body); `npx prisma validate` passes; `npx prisma generate` succeeded (Prisma Client 7.8.0); `npm run build` passes. **Not done:** executing the SQL against any Postgres, so constraint names, trigger interplay and policy behaviour are untested. **The Supabase Vault function names and view columns used in 0041 and 0042 (`vault.create_secret(secret, name, description)`, `vault.update_secret(id, secret)`, `vault.secrets`, `vault.decrypted_secrets.decrypted_secret`) come from prior knowledge and could not be checked against current Supabase documentation (no web access from the authoring environment).** Run the pre-checks at the top of 0041 first.

## 5. How to apply (Supabase dashboard SQL editor)

Open the project dashboard, then SQL editor, then a new query. For each file in the order above, paste the whole file and press Run, and wait for success before starting the next. Run 0034 on its own: Postgres cannot use a new enum value inside the transaction that added it, so 0035 must be a separate run afterwards. If a run fails, the transaction rolls back and nothing from that file is kept, so fix the cause and run the same file again; the files are safe to re-run. Apply to a Supabase branch or a copy first if one exists. After 0034 and the Prisma mirror are merged, run `npx prisma generate` in each environment that builds the backend (this has been done here).

**PAN encryption procedure (owner must follow in this order).** (1) Confirm Vault is enabled (dashboard, Integrations, Vault) and run the read-only pre-checks in the header of 0041; they must show `supabase_vault`, both functions and the `decrypted_secrets` view. (2) Run 0039, then 0041. It stops with a plain error if Vault or 0039 is missing, and it encrypts every existing PAN while leaving the plaintext in place. (3) Do checks 1 to 3 in the header of 0042 (counts match, `get_organizer_pan` returns a 10 character value and writes an audit row with source `vault`). (4) Take a backup. (5) Only then run 0042, which refuses to clear anything unless every row decrypts to its stored value. If any check fails, do not run 0042: the plaintext is still there. Afterwards browsers can no longer `select *` from `organizer_private` (column grants), so client queries must name columns.

## 6. Verification queries (read-only)

```sql
-- 1. Migrations recorded
select version, name from supabase_migrations.schema_migrations where version >= '20261211000030' order by version;   -- up to 0042 once everything is done

-- 2. All 23 new tables exist
select table_name from information_schema.tables where table_schema = 'public' and table_name in (
 'organizer_bank_accounts','organizer_details','event_settings','event_fee_items','event_custom_tabs','event_surveys',
 'coupon_categories','event_divisions','ticket_roster_members','registration_cancellations','registration_change_requests',
 'notification_log','message_opt_outs','waivers','waiver_versions','waiver_events','waiver_signatures',
 'certificate_templates','certificate_template_events','certificate_issues','event_ticket_designs','event_number_schemes',
 'organizer_audit_log') order by 1;   -- expect 23 rows

-- 3. RLS on, and at least one policy, for every new table (expect no rows)
select c.relname, c.relrowsecurity, count(p.policyname) as policies
from pg_class c join pg_namespace n on n.oid = c.relnamespace left join pg_policies p on p.schemaname = 'public' and p.tablename = c.relname
where n.nspname = 'public' and c.relname in (
 'organizer_bank_accounts','organizer_details','event_settings','event_fee_items','event_custom_tabs','event_surveys',
 'coupon_categories','event_divisions','ticket_roster_members','registration_cancellations','registration_change_requests',
 'notification_log','message_opt_outs','waivers','waiver_versions','waiver_events','waiver_signatures',
 'certificate_templates','certificate_template_events','certificate_issues','event_ticket_designs','event_number_schemes',
 'organizer_audit_log')
group by c.relname, c.relrowsecurity having not c.relrowsecurity or count(p.policyname) = 0;

-- 4. New columns on existing tables (expect 26 rows)
select table_name, column_name from information_schema.columns where table_schema = 'public' and (
 (table_name = 'events' and column_name in ('seo_title','seo_description','seo_keywords','noindex','meta_pixel_id','news_url')) or
 (table_name = 'organizer_private' and column_name in ('pan_last4','gst_legal_name')) or
 (table_name = 'coupons' and column_name in ('description','auto_apply','created_by')) or
 (table_name = 'coupon_redemptions' and column_name in ('buyer_email','event_id')) or
 (table_name = 'orders' and column_name in ('source','payment_mode','offline_note','created_by')) or
 (table_name = 'participants' and column_name = 'city') or
 (table_name = 'tickets' and column_name in ('division_id','team_size')) or
 (table_name = 'organizer_broadcasts' and column_name in ('skipped_count','cancelled_at','error')) or
 (table_name = 'event_form_fields' and column_name in ('semantic','max_items','is_sensitive'))) order by 1, 2;

-- 5. Relaxed constraints (both is_nullable should be YES)
select table_name, column_name, is_nullable from information_schema.columns
where table_schema = 'public' and ((table_name = 'coupons' and column_name = 'per_user_limit') or (table_name = 'coupon_redemptions' and column_name = 'user_id'));

-- 6. The sms enum value
select enumlabel from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'notification_channel' order by enumsortorder;

-- 7. Functions and who may run them (service_role only for the redeem, cancel, restore, decide and coverage functions)
select p.proname, pg_get_function_identity_arguments(p.oid) as args,
       has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
       has_function_privilege('service_role', p.oid, 'execute') as service_role
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in ('redeem_coupon','cancel_registration','restore_registration','decide_change_request','waiver_coverage','is_event_organizer_admin');

-- 8. Triggers added
select event_object_table, trigger_name from information_schema.triggers
where trigger_name in ('guard_organizer_bank_account_trg','guard_coupon_scope_trg','guard_ticket_division_trg','guard_broadcast_status_trg',
 'bump_waiver_version_trg','snapshot_waiver_version_trg','protect_waiver_signature_trg','protect_organizer_audit_log_trg',
 'guard_waiver_event_trg','guard_certificate_template_event_trg','guard_form_field_category_trg') order by 1, 2;

-- 10. Coupon-code indexes after 0040 (old one gone, three new ones present)
select indexname from pg_indexes where schemaname = 'public' and tablename = 'coupons' and indexname like 'coupons_code%' order by 1;
-- expect coupons_code_per_organizer, coupons_code_per_seller, coupons_code_platform (and no coupons_code_key)

-- 11. Vault is usable (before 0041)
select extname from pg_extension where extname = 'supabase_vault';
select proname from pg_proc where pronamespace = 'vault'::regnamespace and proname in ('create_secret','update_secret');

-- 12. After 0041: counts only, never the PAN itself
select count(*) filter (where pan is not null and pan_secret_id is null) as not_backfilled,
       count(*) filter (where pan is not null and pan_secret_id is not null) as ready_to_clear,
       count(*) filter (where pan is null and pan_secret_id is not null) as already_cleared
from organizer_private;
select count(*) as decrypts_to_plaintext from organizer_private p join vault.decrypted_secrets d on d.id = p.pan_secret_id
where d.decrypted_secret = upper(btrim(p.pan));   -- must equal ready_to_clear

-- 13. Browsers cannot read the PAN column (expect false, true)
select has_column_privilege('authenticated', 'public.organizer_private', 'pan', 'select') as can_read_pan,
       has_column_privilege('authenticated', 'public.organizer_private', 'pan_last4', 'select') as can_read_last4;

-- 14. Payout gate (expect an organiser with no verified KYC to return false)
select organizer_id, organizer_can_receive_payouts(organizer_id) from organizer_private limit 5;

-- 15. PAN reads are audited
select created_at, changes from organizer_audit_log where action = 'kyc.pan_read' order by id desc limit 5;

-- 9. Nothing was lost: row counts on the touched existing tables are unchanged
select (select count(*) from events) as events, (select count(*) from coupons) as coupons, (select count(*) from orders) as orders, (select count(*) from tickets) as tickets;
```

## 7. Proposed REST endpoints (for the events-api task)

All organiser routes sit behind `SupabaseAuthGuard` plus the existing membership guard (active owner or admin of the organiser), and every `:eventId` or `:id` is checked to belong to that organiser before any query, because the service-role key bypasses RLS. DTO fields use `class-validator`; numbers need `@Type(() => Number)`; every new query param needs a DTO field (whitelist is on). List responses use `{ data, meta }`. Errors: `NotFoundException` for a missing row, a stable `code` for the database error prefixes (`COUPON_*`, `SOLD_OUT`, `TICKET_NOT_CANCELLABLE`, `CHANGE_NOT_PENDING`).

### 7.1 Organiser verification

| Method and path | Auth | DTO summary |
| --- | --- | --- |
| `GET /organiser/:orgId/verification` | member | returns readiness, section status, `pan_last4`, bank last4; never the full PAN |
| `PATCH /organiser/:orgId/profile` | owner or admin | brand name, contacts, `organizer_details` fields |
| `PUT /organiser/:orgId/verification/pan` | owner or admin | `legalName`, `pan` (regex); calls `set_organizer_pan` (encrypts into Vault), audit row without the value |
| `GET /staff/organisers/:orgId/pan` | platform staff only, reason required | calls `get_organizer_pan(org, actor, reason)` with reason `kyc_review`, `gst_invoice`, `payout` or `support`; never cached, never logged, response `Cache-Control: no-store` |
| `PUT /organiser/:orgId/verification/address` | owner or admin | address object |
| `PUT /organiser/:orgId/verification/bank` | owner or admin | holder, bank, IFSC, account number (forwarded to the provider, only last4 stored), UPI |
| `PUT /organiser/:orgId/verification/company` | owner or admin | registration number, signatory, designation |
| `PUT /organiser/:orgId/verification/gst` | owner or admin | GSTIN, legal name |
| `POST /organiser/:orgId/verification/documents` | owner or admin | multipart or signed-URL flow into the private bucket, `doc_type` |
| `POST /organiser/:orgId/verification/submit` | owner | sets `kyc_status = submitted` when paid-tier sections are complete |
| `POST /staff/organisers/:orgId/kyc/approve` | platform staff | sets `kyc_status = verified`, `kyc_verified_at`, `kyc_reviewed_by` together |
| (payout endpoints, Phase 5) | service | **must call `organizer_can_receive_payouts(orgId)` first**; the database trigger on `organizer_payouts` refuses scheduled, processing and paid rows otherwise (`PAYOUT_REQUIRES_FULL_KYC`) |

### 7.2 Event editor and settings

| Method and path | Auth | DTO summary |
| --- | --- | --- |
| `GET/PATCH /organiser/events/:eventId` | admin | editor extras and SEO columns |
| `GET/PUT /organiser/events/:eventId/settings` | admin | 16 booleans, `editLockedAt`, `cancellationRules[]` (`daysBefore`, `refundPct`, descending, 0 to 100) |
| `GET/PUT /organiser/events/:eventId/fees` | admin | `items[]` `{kind, name, amountInr, isActive}` |
| `GET/PUT /organiser/events/:eventId/tabs` | admin | `[{title, body}]`, body sanitised |
| `GET/PUT /organiser/events/:eventId/surveys/:phase` | admin | `{isEnabled, questions[]}` |
| `GET/PUT /organiser/events/:eventId/divisions` | admin | `[{name, gender, minAge, maxAge, isMinor}]` |

### 7.3 Coupons

| Method and path | Auth | DTO summary |
| --- | --- | --- |
| `GET /organiser/coupons` | member | filter by event, status; status computed |
| `POST /organiser/coupons` | admin | `code` (3 to 20, `[A-Z0-9_-]`), `discountType`, `discountValue`, `usageLimit?`, `perUserLimit?`, `startsAt?`, `endsAt?`, `eventId?`, `categoryIds[]`, `autoApply`, `description` |
| `PATCH /organiser/coupons/:id` | admin | same fields; `isActive` toggle |
| `GET /organiser/coupons/:id/redemptions` | admin | paged, buyer email shown masked by default |
| `POST /events/:eventId/coupons/validate` | public, rate-limited | `{code, lines[], email?}`; resolves the code with `resolve_coupon(eventId, code)` (event coupon, then organiser-wide, then platform-wide), never by code alone; returns discount or error code; no listing of codes ever |
| (internal) | service | `redeem_coupon()` called inside the order flow |

### 7.4 Participants, cancellations, changes

| Method and path | Auth | DTO summary |
| --- | --- | --- |
| `GET /organiser/events/:eventId/participants` | admin or event staff | filters: ticket, division, status, payment, source, q (uses `search_participants`), paging |
| `POST /organiser/events/:eventId/participants` | admin | manual add: person, ticketId, divisionId?, team?, roster?, paymentMode, amount, note |
| `POST /organiser/events/:eventId/participants/import` | admin | CSV text or file, up to 500 rows, returns per-row errors, all-or-nothing option |
| `GET /organiser/events/:eventId/participants/export` | admin | CSV, formula-safe cells, audit row |
| `PATCH /organiser/tickets/:ticketId` | admin | division, team, participant number (unique per event) |
| `POST /organiser/events/:eventId/numbers/assign` | admin | applies the scheme to participants without a number |
| `POST /organiser/tickets/:ticketId/cancel` | admin | `reason`, `refundInr`, `refundNote`, `markRefunded` (calls `cancel_registration`) |
| `POST /organiser/tickets/:ticketId/restore` | admin | calls `restore_registration` |
| `GET /organiser/events/:eventId/change-requests` | admin | status filter |
| `POST /organiser/change-requests/:id/decision` | admin | `{approve, note}` (calls `decide_change_request`) |
| `POST /me/tickets/:ticketId/cancellation-request` | signed-in holder | reason |
| `POST /me/tickets/:ticketId/change-requests` | signed-in holder | `kind`, `toValue`, `toCategoryId?`, `toDivisionId?`, `note` |

### 7.5 Communications

| Method and path | Auth | DTO summary |
| --- | --- | --- |
| `POST /organiser/events/:eventId/broadcasts/preview` | admin | audience filter, channel; returns recipient and skipped counts |
| `POST /organiser/events/:eventId/broadcasts` | admin | `channel`, `audience`, `segment`, `subject?`, `body` (max 4000), `scheduledAt?`; checks settings notify flags and opt-outs |
| `GET /organiser/broadcasts`, `GET /organiser/broadcasts/:id` | member | list and detail |
| `POST /organiser/broadcasts/:id/cancel` | admin | only while `scheduled` |
| `GET /organiser/notification-log` | admin | filters: event, channel, status, date; recipient masked by default |
| `POST /webhooks/notifications/:provider` | provider signature | updates `notification_log` by provider id |
| `GET /unsubscribe/:token` | public | writes `message_opt_outs` |

### 7.6 Waivers, certificates, designs, forms

| Method and path | Auth | DTO summary |
| --- | --- | --- |
| `GET/POST /organiser/waivers`, `PATCH/DELETE-as-deactivate /organiser/waivers/:id` | admin | name, body, required, minor clause, guardian body, `allEvents`, `eventIds[]` |
| `GET /organiser/events/:eventId/waivers/coverage` | admin | from `waiver_coverage()` |
| `GET /events/:eventId/waivers` | public | active waivers covering the event, text only |
| `POST /events/:eventId/waivers/:waiverId/sign` | checkout session or OTP | `ticketId`, signer, guardian fields; server computes the hash, IP, version |
| `POST /organiser/tickets/:ticketId/waivers/:waiverId/record` | admin | offline signature, `method = offline`, `recordedBy` |
| `GET/POST/PATCH /organiser/certificate-templates` | admin | template fields; logo via Storage |
| `POST /organiser/events/:eventId/certificates/issue` | admin | template, ticket ids or all finishers, optional position and result |
| `GET /certificates/verify/:code` | public, rate-limited | name, event, issue date only |
| `GET/PUT /organiser/events/:eventId/ticket-design`, `.../number-scheme` | admin | design and scheme fields |
| `GET/PUT /organiser/events/:eventId/form` | admin | ordered questions with the `semantic` and `maxItems` rules |

## 8. Risks

| # | Risk | Detail and mitigation |
| --- | --- | --- |
| R1 | PAN storage (decided Q7: encrypt now) | The PAN moves into Supabase Vault (0041): authenticated encryption, key managed by Supabase, not in dumps. `organizer_private` keeps `pan_secret_id` and `pan_last4`; a trigger encrypts every new or changed PAN, whoever writes it; `get_organizer_pan` is service-role only, takes a mandatory reason and writes an audit row (without the PAN) each time. Browsers lose `SELECT` on `pan` and `pan_secret_id` through column grants (the table-level grant is revoked and every other column granted, because one column cannot be revoked from a table-level grant). **Residual risks:** (a) the plaintext stays until 0042 is run; (b) the service role and database superusers can still decrypt, so protect that key (GA-001 rotation is still open); (c) the Vault API in 0041 is unverified against current docs; (d) fallback if Vault is unavailable is AES-256-GCM in NestJS with the key in env; (e) anything that reads PAN through PostgREST `select *` will now be refused. |
| R2 | Bank account numbers | Never stored: only `account_last4` and the provider's account reference. The number must pass straight to the provider and stay out of logs, error messages and `changes` in the audit log. |
| R3 | Payments | No provider is chosen (ADR-007). Refunds, payouts and add-on charging are recorded but not executed. Card data must never touch our servers. `cancel_registration` records the refund outcome only. |
| R4 | RLS is not the server's authorisation | The backend uses the service role. Every endpoint above must check organiser membership and that the event or ticket belongs to that organiser. A missing check is a cross-tenant leak that RLS will not stop. |
| R5 | Guests | Guests (no account) cannot use the RLS participant policies, so their cancellation, change and waiver flows need OTP-checked endpoints (Phase 6). |
| R6 | Minors' data | Roster members and participants can be under 18 (name, birth date, guardian). Organiser admins only; consider a retention rule and a guardian-consent audit trail. |
| R7 | Retention and DPDP | `notification_log` holds recipients and message bodies (90-day expiry needs a purge job); `waiver_signatures` hold IP addresses; coupon redemptions hold emails. Erasure requests need a staff-session procedure because signatures and the audit log are append-only. Owner to set retention periods. |
| R8 | Waiver and publish gate | `tickets_confirmed_needs_waiver` (0023) refuses a confirmed ticket without `waiver_accepted_at`, so manual and imported registrations cannot be confirmed until the backend records an offline consent or the check is relaxed (Q4). The 0023 publish gate also requires `events.waiver_text`, which organiser-level waivers do not set. |
| R9 | Counters drift | Coupon `used_count` is changed only through `redeem_coupon()`; any other writer can break the limit. `affiliates.clicks/conversions` (0025) are denormalised and race-prone. |
| R10 | Browser-writable organiser tables | Organiser admins can write settings, fees, tabs, waivers, templates directly through the Supabase client. Free-text fields (`event_custom_tabs.body`, `waivers.body`) must be treated as untrusted when rendered. |
| R11 | Policies are create-once | The helper never alters an existing policy; a policy mistake found later needs a new migration. |
| R12 | Untested SQL | Syntax and plpgsql bodies were parsed offline; nothing was executed. Run on a branch first. |
| R14 | Payout eligibility | `organizer_can_receive_payouts` requires `kyc_status = 'verified'`, a timestamp, a named reviewer, a legal name, a PAN and a verified primary bank account. Staff who approve KYC by hand in the SQL editor must also set `kyc_reviewed_by` or the organiser stays blocked (fails closed). The lite check (0029) only unlocks publishing paid events. |
| R15 | Coupon lookup | After 0040 the same code text can exist for several organisers. Any lookup by code alone is a bug; use `resolve_coupon`. A platform-wide code and an organiser code with the same text are both allowed; the organiser's wins for that organiser's events. |
| R13 | Prisma drift outside this change | `schema.prisma` does not yet mirror 0027 (participants, answers, order buyer columns, nullable `orders.user_id`), 0028, 0029 or the 0025 tables (`api_keys`, `affiliates`, `event_referral_goals`). `CheckoutOrder.userId` is still required in Prisma although the column is nullable in the database. Models added here use plain uuid columns for those missing targets. Mirroring them is a separate task. |

## 9. Assumptions

1. 0027 is applied (GA-070 verified it on 2026-12-01). 0028 and 0029 may or may not be applied; nothing here depends on them.
2. A ticket type (`event_categories`) is not a division; divisions are a second dimension (the demo's "category"). This needs the owner's agreement (Q1).
3. The participant number stays `tickets.bib_number` (optional, free text, unique per event); no rename.
4. Organiser-owned rows belong to `organizers`, authorised through `is_organizer_admin` (owner or admin). Plain members and event staff get no write access.
5. Money is integer rupees, consistent with the existing schema.
6. Demo coupon "valid to" is inclusive of the whole day.
7. SMS and WhatsApp stay simulated until providers exist; the schema only logs attempts.
8. Names in SQL use the existing American spelling `organizer_*`; UI and API paths use `organiser`.
9. Full-text content such as waiver text lives in the database; images (logos, certificates) live in private Storage buckets by path.

## 10. Open questions for the owner

| # | Question | Default taken |
| --- | --- | --- |
| Q1 | Is a division (age group, gender class, level) a separate concept from the ticket type, as modelled by `event_divisions`? Or should it be encoded in ticket types? | separate table |
| Q2 | Retention periods: notification log (90 days proposed), audit log, signatures, roster data for minors. | 90 days for the log only |
| Q3 | ~~Platform-wide coupon-code uniqueness?~~ **DECIDED 2026-12-11: unique per organiser.** | 0040 |
| Q4 | (still open) How should an organiser-added participant satisfy the waiver rule? Options: record an offline consent, send a signing link and keep the ticket `reserved` until signed, or relax `tickets_confirmed_needs_waiver` for source `manual`. | not changed |
| Q5 | Extend `create_registration()` for manual and import registrations in the events-api task, or write a second function? | deferred to that task |
| Q6 | Which providers for email, SMS (DLT registration) and WhatsApp Business? | none |
| Q7 | ~~Encrypt the PAN now? Lite check or full KYC for payouts?~~ **DECIDED 2026-12-11: encrypt now (Vault); payouts need full KYC; lite check only for publishing paid events.** | 0041, 0042 |
| Q8 | Are add-ons and custom fees charged as order lines (needs a new order-lines table for tickets) or folded into the ticket price? | stored as configuration only |
| Q9 | Instagram reels: store as media rows or drop the field? | undecided |
| Q10 | Should settings default to the demo values when no `event_settings` row exists (the API supplies defaults) or should event creation insert a row? | API supplies defaults |
| Q11 | Permission model: should plain organiser `member`s and event staff be able to see participants and send messages, or admins only? | admins only for writes, staff for check-in reads |
| Q12 | Is `organizer_details.declared_org_type` (individual, company, trust) enough, or do we need to collect the legal form (LLP, Pvt Ltd) directly in the wizard so it maps to `organizer_private.business_type`? | declared type kept separately |

## 11. Files

- Migrations: `supabase/migrations/20261211000030_organizer_verification_details.sql` to `20261211000042_FINAL_clear_plaintext_pan.sql` (13 files; 0040 coupons, 0041 PAN Vault and payout gate, 0042 FINAL).
- Schema mirror: `prisma/schema.prisma`, below the "GoAthletix Event Discovery Models" banner only.
- This note.
- Not touched: the stale `backend/` and `frontend/` trees, the phantom trading models, `src/`, the frontend, any database.
