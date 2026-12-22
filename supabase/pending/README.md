# supabase/pending

Hand-run SQL that is NOT in `supabase/migrations/` on purpose: the Supabase GitHub integration runs that folder automatically. The owner runs each file in the Supabase SQL editor. All files are idempotent and additive.

| File | Purpose | Status |
| --- | --- | --- |
| 20261216000001_event_categories_is_active.sql | Switch ticket types off | Applied, verified 2026-12-16 |
| 20261216000002_event_day_marks.sql | Event-day marks and log | Applied, verified 2026-12-16 |
| 20261216000003_event_page_fields.sql | Event page sections as jsonb | Applied, verified 2026-12-17 |
| 20261216000004_event_form_fields.sql | Question show-if rules, saved stations | Applied, verified 2026-12-18 |
| 20261218000001_registration_lifecycle.sql | Confirm orders, release expired holds | Applied, verified 2026-12-18 |
| 20261218000003_event_lifecycle.sql | Cancel reason, original date | Applied, verified 2026-12-18 |
| 20261218000004_event_day_robustness.sql | Idempotent atomic marks | Applied, verified 2026-12-18 |
| 20261218000005_reports.sql | Report indexes | Applied (owner), objects not individually checked |
| 20261218000006_roles_invitations.sql | Roles, invitations, event-scoped check-in, bank change time | Applied, verified 2026-12-18 |
| 20261219000001_security_hardening.sql | Dual-control PAN reveal requests (kyc_pan_reveal_requests) | Applied (owner 2026-12-21), table verified |
| 20261221000004_workspace_tasks_bin_branding.sql | Task manager table (organiser_tasks), events.deleted_at, organizers.brand_color | Applied (owner 2026-12-22), objects verified by API |
| 20261221000003_growth_tools.sql | Tracking links, orders.source_code, lucky draw tables | Applied (owner 2026-12-22), objects verified by API |
| 20261222000001_tickets_transferred_at.sql | Optional tickets.transferred_at column for organiser transfer | Applied (owner 2026-12-22), column verified by API |
| 20261222000002_bib_and_kyc.sql | assign_bibs() function, kyc_requested_fields column, kyc_status needs_more_info value | Applied (owner 2026-12-22), function and column verified by API; KYC constraint not visible over REST |
| 20261222000003_results_waitlist_teams.sql | events_results, events_waitlist, events_waitlist_invites, team_members | Applied (owner 2026-12-22), tables verified by API |
| 20261222000004_platform.sql | organiser_api_keys (hashed, scoped) | Applied (owner 2026-12-22), table verified by API |
| 20261223000001_confirmation_and_feedback.sql | event_settings.confirmation_template (classic, pass, compact, celebration), booking_feedbacks table (RLS on, no public policy) | NOT APPLIED |
| 20261223000002_message_log_whatsapp_templates.sql | whatsapp_templates table, idx_notification_log_ticket_created index | NOT APPLIED |
| 20261223000003_draw_exclude_previous_winners.sql | organiser_draws.exclude_previous_winners boolean (redraw keeps skipping earlier winners) | NOT APPLIED |
| 20261223000004_event_click_counts.sql | event_click_counts (daily click totals per event and kind) and record_event_click() | NOT APPLIED |

Irreversible scripts live in `../manual/` and are never listed here.
