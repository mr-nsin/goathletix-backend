-- GA-076 stream A: post-event survey links and answers, and public volunteer / sponsor / feedback forms.
-- Additive and idempotent. No DROP TABLE, TRUNCATE or DELETE. The owner applies it from the Supabase SQL editor.
-- RLS is on with no policies: only the backend (service role) reads or writes these tables.

BEGIN;

CREATE TABLE IF NOT EXISTS event_survey_invites (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id     uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  ticket_id    uuid NOT NULL REFERENCES tickets (id) ON DELETE CASCADE,
  phase        text NOT NULL DEFAULT 'post' CHECK (phase IN ('post')),
  token        text NOT NULL UNIQUE CHECK (token ~ '^[A-Za-z0-9_-]{32,64}$'),
  answers      jsonb CHECK (answers IS NULL OR jsonb_typeof(answers) = 'array'),   -- [{"question": "...", "answer": "..."}]
  submitted_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ticket_id, phase)
);
CREATE INDEX IF NOT EXISTS idx_survey_invites_event ON event_survey_invites (event_id, submitted_at);

CREATE TABLE IF NOT EXISTS organiser_public_forms (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id uuid NOT NULL REFERENCES organizers (id) ON DELETE CASCADE,
  event_id     uuid REFERENCES events (id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('volunteer', 'sponsor', 'feedback')),
  slug         text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) <= 80),
  is_enabled   boolean NOT NULL DEFAULT false,
  intro        text CHECK (intro IS NULL OR char_length(intro) <= 600),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
-- One form of each kind for the organiser as a whole, and one per event.
CREATE UNIQUE INDEX IF NOT EXISTS uq_public_forms_scope
  ON organiser_public_forms (organizer_id, kind, coalesce(event_id, '00000000-0000-0000-0000-000000000000'::uuid));

CREATE OR REPLACE TRIGGER update_organiser_public_forms_modtime
  BEFORE UPDATE ON organiser_public_forms FOR EACH ROW EXECUTE FUNCTION update_modified_column();

CREATE TABLE IF NOT EXISTS organiser_form_replies (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id      uuid NOT NULL REFERENCES organiser_public_forms (id) ON DELETE CASCADE,
  organizer_id uuid NOT NULL REFERENCES organizers (id) ON DELETE CASCADE,
  name         text CHECK (name IS NULL OR char_length(name) <= 120),
  email        text CHECK (email IS NULL OR char_length(email) <= 254),
  phone        text CHECK (phone IS NULL OR char_length(phone) <= 20),
  company      text CHECK (company IS NULL OR char_length(company) <= 160),
  rating       smallint CHECK (rating IS NULL OR rating BETWEEN 1 AND 10),
  message      text CHECK (message IS NULL OR char_length(message) <= 2000),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_form_replies_form ON organiser_form_replies (form_id, created_at DESC);

ALTER TABLE event_survey_invites   ENABLE ROW LEVEL SECURITY;
ALTER TABLE organiser_public_forms ENABLE ROW LEVEL SECURITY;
ALTER TABLE organiser_form_replies ENABLE ROW LEVEL SECURITY;

COMMIT;
