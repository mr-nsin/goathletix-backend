-- 99 RECORD. Run AFTER you have applied files, keeping only the rows for files you really ran.
insert into supabase_migrations.schema_migrations (version, name) values
  ('20261210000030','publish_gate_free_and_lite_check'),
  ('20261211000030','organizer_verification_details'),
  ('20261211000031','event_editor_settings_fees'),
  ('20261211000032','event_coupons'),
  ('20261211000033','registration_extras_changes_cancellations'),
  ('20261211000034','notification_channel_sms'),
  ('20261211000035','communications_notification_log'),
  ('20261211000036','waivers_signatures'),
  ('20261211000037','certificates_and_designs'),
  ('20261211000038','custom_registration_forms'),
  ('20261211000039','organizer_audit_log'),
  ('20261211000040','coupon_codes_unique_per_organizer'),
  ('20261211000041','organizer_pan_vault_and_payout_gate')
on conflict (version) do nothing;
