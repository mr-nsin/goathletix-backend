-- 0035: communicate and notification log (GA-071 Phase 3).
--
-- The demo's Communicate screen builds an audience from filters (ticket, category or division, status, payment), picks a channel
-- (email, SMS, WhatsApp, in-app), merges fields such as {first_name}, then logs one entry per send, scheduled or sent. Nothing is
-- delivered in the demo. Mapping:
--   Announcement entry                 organizer_broadcasts (0022, one row per send action) - gains three columns here
--   audience filter                    organizer_broadcasts.audience = 'registrants' + segment jsonb
--                                      {"ticket_category_id": uuid, "division_id": uuid, "status": "confirmed", "payment": "paid"}
--   recipients / skipped               organizer_broadcasts.recipient_count / skipped_count
--   scheduledFor, state                scheduled_at, status (draft, scheduled, sending, sent, failed, cancelled)
--   delivery log (one row per message) notification_log (NEW): status, error, provider reference, 90-day expiry
--   unsubscribe / do-not-contact       message_opt_outs (NEW)
-- Built-in message templates and the merge-field list are constants in the UI and need no table.
--
-- Delivery itself (SMTP, an SMS gateway with DLT registration, the WhatsApp Business API) is not part of this migration: it needs a
-- provider decision. The tables are written to by a backend worker with the service role.
--
-- Additive and idempotent. No DROP, TRUNCATE or DELETE statements. The 90-day purge is a scheduled backend job
-- (a qualified delete on expires_at), not part of this file.
-- Rollback hint (comments only):
--   -- DROP TABLE notification_log, message_opt_outs;
--   -- ALTER TABLE organizer_broadcasts DROP COLUMN skipped_count, DROP COLUMN cancelled_at, DROP COLUMN error;
--
-- Requires 0022, 0027, 0031, and 0034 applied as its own run (the 'sms' enum value). NOT APPLIED from the repository.

BEGIN;

CREATE OR REPLACE FUNCTION pg_temp.ga_policy(p_table text, p_name text, p_cmd text, p_using text, p_check text)
RETURNS void LANGUAGE plpgsql AS $fn$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = p_table AND policyname = p_name) THEN
    EXECUTE format('CREATE POLICY %I ON public.%I FOR %s%s%s', p_name, p_table, p_cmd,
                   CASE WHEN p_using IS NOT NULL THEN ' USING (' || p_using || ')' ELSE '' END,
                   CASE WHEN p_check IS NOT NULL THEN ' WITH CHECK (' || p_check || ')' ELSE '' END);
  END IF;
END;
$fn$;

-- ---------------------------------------------------------------------------
-- 1. organizer_broadcasts: three more columns, and a guard so a browser session cannot fake "sent"
-- ---------------------------------------------------------------------------
ALTER TABLE organizer_broadcasts
  ADD COLUMN IF NOT EXISTS skipped_count integer CHECK (skipped_count >= 0),   -- people left out: no email or mobile for the channel, or opted out
  ADD COLUMN IF NOT EXISTS cancelled_at  timestamptz,
  ADD COLUMN IF NOT EXISTS error         text;

CREATE INDEX IF NOT EXISTS idx_organizer_broadcasts_org_created ON organizer_broadcasts (organizer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_organizer_broadcasts_event       ON organizer_broadcasts (event_id) WHERE event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_organizer_broadcasts_due         ON organizer_broadcasts (scheduled_at) WHERE status = 'scheduled';

-- Only the backend worker (service role) or staff may move a broadcast to sending, sent or failed, or write the counts.
CREATE OR REPLACE FUNCTION guard_broadcast_status()
RETURNS trigger AS $$
BEGIN
  IF NOT is_staff_session() THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.status NOT IN ('draft', 'scheduled') THEN NEW.status := 'draft'; END IF;
      NEW.sent_at := NULL;
      NEW.recipient_count := NULL;
      NEW.skipped_count := NULL;
      NEW.error := NULL;
    ELSE
      IF NEW.status IN ('sending', 'sent', 'failed') AND NEW.status <> OLD.status THEN NEW.status := OLD.status; END IF;
      NEW.sent_at := OLD.sent_at;
      NEW.recipient_count := OLD.recipient_count;
      NEW.skipped_count := OLD.skipped_count;
      NEW.error := OLD.error;
      NEW.organizer_id := OLD.organizer_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

CREATE OR REPLACE TRIGGER guard_broadcast_status_trg
  BEFORE INSERT OR UPDATE ON organizer_broadcasts FOR EACH ROW EXECUTE FUNCTION guard_broadcast_status();

-- ---------------------------------------------------------------------------
-- 2. notification_log: one row per message attempt
-- ---------------------------------------------------------------------------
-- recipient and body hold personal data (an email or mobile number, a name inside the merged text). Organiser admins of the owning
-- organiser can read them; nobody else. expires_at implements the 90-day retention: the purge job removes rows past it.
CREATE TABLE IF NOT EXISTS notification_log (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id        uuid NOT NULL REFERENCES organizers (id) ON DELETE CASCADE,
  event_id            uuid REFERENCES events (id) ON DELETE SET NULL,
  broadcast_id        uuid REFERENCES organizer_broadcasts (id) ON DELETE SET NULL,
  ticket_id           uuid REFERENCES tickets (id) ON DELETE SET NULL,
  participant_id      uuid REFERENCES participants (id) ON DELETE SET NULL,
  channel             notification_channel NOT NULL,
  kind                text NOT NULL DEFAULT 'announcement'
                      CHECK (kind IN ('announcement', 'confirmation', 'reminder', 'waiver', 'certificate', 'payment', 'system')),
  recipient           text NOT NULL,
  subject             text CHECK (char_length(subject) <= 300),
  body                text NOT NULL CHECK (char_length(body) <= 4000),
  status              text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'delivered', 'failed', 'skipped', 'bounced')),
  error               text,
  provider            text,
  provider_message_id text,
  attempts            smallint NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  sent_at             timestamptz,
  delivered_at        timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  expires_at          timestamptz NOT NULL DEFAULT (now() + interval '90 days')
);

CREATE INDEX IF NOT EXISTS idx_notification_log_org_created   ON notification_log (organizer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notification_log_event_created ON notification_log (event_id, created_at DESC) WHERE event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_notification_log_broadcast     ON notification_log (broadcast_id) WHERE broadcast_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_notification_log_ticket        ON notification_log (ticket_id) WHERE ticket_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_notification_log_participant   ON notification_log (participant_id) WHERE participant_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_notification_log_work          ON notification_log (created_at) WHERE status IN ('queued', 'failed');
CREATE INDEX IF NOT EXISTS idx_notification_log_expiry        ON notification_log (expires_at);
CREATE UNIQUE INDEX IF NOT EXISTS notification_log_provider_ref
  ON notification_log (provider, provider_message_id) WHERE provider_message_id IS NOT NULL;   -- a delivery webhook updates exactly one row

ALTER TABLE notification_log ENABLE ROW LEVEL SECURITY;
SELECT pg_temp.ga_policy('notification_log', 'Organiser admins read their notification log', 'SELECT',
  'is_organizer_admin(organizer_id, auth.uid())', NULL);
-- Writes: backend worker only.

-- ---------------------------------------------------------------------------
-- 3. message_opt_outs: people who asked not to be contacted on a channel
-- ---------------------------------------------------------------------------
-- organizer_id NULL = a platform-wide opt-out. recipient_norm is a lower-cased email, or the last 10 digits of a mobile number.
CREATE TABLE IF NOT EXISTS message_opt_outs (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id   uuid REFERENCES organizers (id) ON DELETE CASCADE,
  channel        notification_channel NOT NULL,
  recipient_norm text NOT NULL CHECK (char_length(recipient_norm) BETWEEN 5 AND 254),
  reason         text CHECK (char_length(reason) <= 200),
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS message_opt_outs_unique
  ON message_opt_outs (coalesce(organizer_id, '00000000-0000-0000-0000-000000000000'::uuid), channel, recipient_norm);
CREATE INDEX IF NOT EXISTS idx_message_opt_outs_lookup ON message_opt_outs (channel, recipient_norm);

ALTER TABLE message_opt_outs ENABLE ROW LEVEL SECURITY;
SELECT pg_temp.ga_policy('message_opt_outs', 'Organiser admins read their opt-outs', 'SELECT',
  'organizer_id IS NOT NULL AND is_organizer_admin(organizer_id, auth.uid())', NULL);
-- Writes: the unsubscribe endpoint and the backend (service role).

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261211000035', 'communications_notification_log') ON CONFLICT DO NOTHING;

COMMIT;
