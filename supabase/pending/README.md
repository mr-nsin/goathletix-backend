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
| 20261223000001_confirmation_and_feedback.sql | event_settings.confirmation_template (classic, pass, compact, celebration), booking_feedbacks table (RLS on, no public policy) | Applied (owner 2026-12-23), objects verified by API |
| 20261223000002_message_log_whatsapp_templates.sql | whatsapp_templates table, idx_notification_log_ticket_created index | Applied (owner 2026-12-23), objects verified by API |
| 20261223000003_draw_exclude_previous_winners.sql | organiser_draws.exclude_previous_winners boolean (redraw keeps skipping earlier winners) | Applied (owner 2026-12-23), objects verified by API |
| 20261223000004_event_click_counts.sql | event_click_counts (daily click totals per event and kind) and record_event_click() | Applied (owner 2026-12-23), objects verified by API |
| 20261224000001_confirmation_styles.sql | confirmation_styles table (7 seeded styles, RLS on, no policy); replaces the event_settings confirmation CHECK with a foreign key | Applied (owner 2026-12-23), objects verified by API |
| 20261224000004_feedback_scale_10.sql | booking_feedbacks.rating widened to 1-10, tags text[] (max 5, fixed list) | Applied (owner 2026-12-23), objects verified by API |
| 20261224000003_event_landing_config.sql | event_settings.landing jsonb (landing page template and customisation, 8 KB cap), organizers.landing_defaults jsonb | Applied (owner 2026-12-23), objects verified by API |
| 20261226000001_organiser_domains.sql | organiser_domains table for custom domains (RLS on, no policies) | Applied (owner 2026-12-23), objects verified by API |
| 20261226000002_landing_experiment_counts.sql | landing_experiment_counts (daily views and register clicks per landing page version) and record_landing_experiment(), RLS on, no policy, service_role only | Applied (owner 2026-12-23), objects verified by API |
| 20261225000001_seller_dashboard.sql | sellers.banner_url and seller_audit_log (append only, RLS on, no policy) for the seller dashboard | Applied (owner 2026-12-23), objects verified by API |
| 20261228000001_landing_content_size.sql | Replaces the 8 KB check on event_settings.landing and organizers.landing_defaults with 48 KB (added sections and extra pages). Needs 20261224000003 first | Applied 2026-12-24 (owner; size check not readable over the API) |
| 20261229000010_surveys_public_forms.sql | event_survey_invites (private one-time post-event survey links and answers), organiser_public_forms, organiser_form_replies (RLS on, no policy) | Applied and verified over the API 2026-12-24 |
| 20261229000011_organiser_public_profile.sql | organizers.tagline, public_email, public_phone, gallery_urls (public by design) | Applied and verified over the API 2026-12-24 |
| 20261229000012_organiser_questions.sql | organiser_questions for "Ask the organiser" (RLS on, no policy) | Applied and verified over the API 2026-12-24 |
| 20261229000013_privacy_requests.sql | privacy_requests: account deletion requests, recorded only (RLS on, no policy) | Applied and verified over the API 2026-12-24 |
| 20261230000011_event_courses_and_venue_pin.sql | events.courses (drawn routes); venue pin copied to geo_location by trigger (GA-077) | Applied 2026-12-28 |
| 20261230000021_group_member_discounts.sql | GA-077 event_discount_rules (RLS on, no policy) | Applied 2026-12-28 |
| 20261230000022_virtual_activities.sql | GA-077 virtual_activities (RLS on, no policy) | Applied 2026-12-28 |
| 20261230000001_notification_reads.sql | organiser_notification_reads: per-person read mark for the header bell (RLS on, no policy) | Applied 2026-12-28 |
| 20261230000002_organiser_help_requests.sql | organiser_help_requests: help requests with status and reply (RLS on, no policy) | Applied 2026-12-28 |
| 20261230000030_organiser_webhooks.sql | organiser_webhooks, organiser_webhook_deliveries (RLS on, no policy) and two ticket triggers that queue deliveries | Applied 2026-12-28 |
| 20261230000031_event_series_owner.sql | event_series.organizer_id, so a series belongs to one organiser | Applied 2026-12-28 |
| 20261230000032_event_photo_links.sql | event_photo_links: race photo gallery and BIB links (RLS on, no policy) | Applied 2026-12-28 |
| 20270101000001_seller_launch.sql | GA-078 product_reviews.seller_reply (guarded), product_questions, seller_invitations, seller_help_requests (RLS on, no policy) | Applied (owner 2026-12-29), tables, columns and buckets verified over the API |
| 20261231000001_online_payments_addons.sql | ticket_addons (RLS on, no policy) and two unique indexes on payments | Applied (owner 2026-12-29), tables, columns and buckets verified over the API |
| 20261231000002_storage_images.sql | Storage buckets event-media (public) and participant-photos (private), participants.photo_path | Applied (owner 2026-12-29), tables, columns and buckets verified over the API |
| 20270103000001_seller_kyc.sql | GA-078 seller PAN in Vault (set_seller_pan, get_seller_pan), seller_bank_accounts (RLS on, no policy), no active store without complete verified KYC | Applied (owner 2026-12-29), objects verified over the API (triggers, constraints and RLS not readable) |
| 20270102000001_organiser_event_updates.sql | event_updates: notes an organiser posts to the ticket page (RLS on, no policy) | Applied (owner 2026-12-29), table and columns verified over the API |
| 20270105000001_seller_agreement.sql | GA-078 seller_agreement_acceptances: accepted version, when, who (RLS on, no policy). Needed only once SELLER_AGREEMENT_VERSION and SELLER_AGREEMENT_URL are set | Applied (owner 2026-12-29), objects verified over the API (triggers, constraints and RLS not readable) |
| 20270105000002_seller_storefront.sql | GA-078 sellers.storefront: saved layout of the public store page | Applied, verified over the API 2026-12-31 (indexes, triggers and policies not readable) |
| 20270106000001_seller_videos.sql | GA-078 public bucket store-media for store videos (MP4 or WebM, 25 MB) | Applied, verified over the API 2026-12-31 (indexes, triggers and policies not readable) |
| 20270104000001_organiser_participant_codes.sql | participant_codes, participant_sessions for the participant self-service page (RLS on, no policy) | Applied (owner 2026-12-29), objects verified over the API (triggers, constraints and RLS not readable) |
| 20270104000002_organiser_import_batches.sql | participant_import_batches and tickets.import_batch_id for upload history and undo | Applied (owner 2026-12-29), objects verified over the API (triggers, constraints and RLS not readable) |
| 20270104000003_organiser_field_locks.sql | event_settings.locked_fields | Applied (owner 2026-12-29), objects verified over the API (triggers, constraints and RLS not readable) |
| 20270104000004_organiser_id_proof.sql | event_settings.require_id_proof, participants.id_proof_path, private bucket participant-documents | Applied (owner 2026-12-29), objects verified over the API (triggers, constraints and RLS not readable) |
| 20270104000005_organiser_favicon.sql | organizers.favicon_url | Applied (owner 2026-12-29), objects verified over the API (triggers, constraints and RLS not readable) |
| 20270104000006_organiser_sales_end_bundles.sql | event_settings.sales_end_at, event_fee_items.bundle_items | Applied (owner 2026-12-29), objects verified over the API (triggers, constraints and RLS not readable) |
| 20270104000007_organiser_traffic.sql | event_traffic_counts and record_event_traffic() (RLS on, no policy, service_role only) | Applied (owner 2026-12-29), objects verified over the API (triggers, constraints and RLS not readable) |
| 20270107000001_event_reminders.sql | event_reminders and event_reminder_sends for reminder emails (RLS on, no policy) | Applied, verified over the API 2026-12-31 (indexes, triggers and policies not readable) |
| 20270108000001_organiser_order_extras.sql | order_extras for add-ons and upgrades bought after registration, one delivery per add-on (RLS on, no policy) | Applied, verified over the API 2026-12-31 (indexes, triggers and policies not readable) |
| 20270108000002_organiser_winner_verification.sql | events_results.verified_at / verified_by, event_settings.verify_winners | Applied, verified over the API 2026-12-31 (indexes, triggers and policies not readable) |
| 20270108000003_organiser_public_page.sql | organiser_pages: published and draft design of the public organiser page (RLS on, no policy) | Applied, verified over the API 2026-12-31 (indexes, triggers and policies not readable) |
| 20270109000001_seller_order_cancel.sql | GA-078 seller_orders cancel_reason, cancelled_by, refund_due_inr and cancel_seller_order() (service_role only). Cancel answers 503 until applied | Applied, verified over the API 2026-12-31 (indexes, triggers and policies not readable) |
| 20270110000001_seller_stock_reservation.sql | GA-078 stock holds for gear orders: seller_orders.stock_state, orders.checkout_key and stock_hold_until, place_gear_order / confirm_gear_order / release_expired_gear_holds (service_role only), trigger that settles stock on ship and cancel. Replaces cancel_seller_order(): run after 20270109000001, and again if that one is re-run | Applied, verified over the API 2026-12-31 (indexes, triggers and policies not readable) |
| 20270111000001_organiser_documents.sql | Private bucket organiser-documents for verification documents (rows go in the existing organizer_kyc_documents). Upload answers 503 until applied | Applied, verified over the API 2026-12-31 (indexes, triggers and policies not readable) |
| 20270112000001_design_studio.sql | `design` jsonb on certificate_templates, event_ticket_designs, event_number_schemes. Without it the designers save only colours and wording | Not applied |

Irreversible scripts live in `../manual/` and are never listed here.
