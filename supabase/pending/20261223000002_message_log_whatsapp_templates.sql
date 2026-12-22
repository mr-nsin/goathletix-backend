-- Message log index + WhatsApp template drafts (Communicate screens).
-- NOT APPLIED. Apply from the Supabase dashboard SQL editor. Additive and idempotent: safe to run twice.
-- No DROP, no TRUNCATE, no unqualified DELETE. Code degrades ("setup needed" / 503) until this runs.
--
-- Per-recipient message log: NOT a new table. notification_log (migration 20261211000035) already holds one row per
-- message per participant (ticket_id, participant_id, channel, kind, subject, body, status, error, sent_at). The
-- broadcast send path already writes those rows as 'queued' (or 'skipped'; error 'opted_out' = unsubscribed).
-- This file only adds the index the per-person "Messages" tab needs.
--
-- Rollback hint (comments only): -- DROP TABLE whatsapp_templates; -- DROP INDEX idx_notification_log_ticket_created;

BEGIN;

CREATE INDEX IF NOT EXISTS idx_notification_log_ticket_created
  ON notification_log (ticket_id, created_at DESC) WHERE ticket_id IS NOT NULL;

-- WhatsApp templates an organiser drafts. There is no WhatsApp provider yet: nothing is sent and nothing is
-- submitted to Meta. status is only draft or ready; Meta approval happens at the provider, later.
CREATE TABLE IF NOT EXISTS whatsapp_templates (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id uuid NOT NULL REFERENCES organizers (id) ON DELETE CASCADE,
  name         text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 80),
  category     text NOT NULL DEFAULT 'custom' CHECK (category IN ('confirmation', 'reminder', 'update', 'custom')),
  header       text CHECK (header IS NULL OR char_length(header) <= 60),
  body         text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1024),
  footer       text CHECK (footer IS NULL OR char_length(footer) <= 60),
  buttons      jsonb NOT NULL DEFAULT '[]'::jsonb
               CHECK (jsonb_typeof(buttons) = 'array' AND jsonb_array_length(buttons) <= 2),
  status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'ready')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organizer_id, name)
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_templates_org ON whatsapp_templates (organizer_id, updated_at DESC);

-- The API uses the service key. RLS on with no policy keeps the browser (anon and signed-in keys) out.
ALTER TABLE whatsapp_templates ENABLE ROW LEVEL SECURITY;

COMMIT;
