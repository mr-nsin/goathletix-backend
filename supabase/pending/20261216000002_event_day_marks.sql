-- Event-day marks (GA-071 wave 3): check-in, kit/bib, medal, refreshment shared by volunteers on several devices.
-- event_day_marks holds the current state per (ticket, item); event_day_log is an append-only trail (incl. refused repeat scans).
-- Service role only: RLS is on, no client policies, anon/authenticated are revoked. Additive and idempotent, no DROP/TRUNCATE/DELETE.
-- NOT APPLIED. Apply from the Supabase dashboard SQL editor. Until then the API answers 503.
-- Rollback hint (comments only): -- DROP TABLE event_day_log; DROP TABLE event_day_marks;

BEGIN;

CREATE TABLE IF NOT EXISTS event_day_marks (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id  uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  ticket_id uuid NOT NULL REFERENCES tickets (id) ON DELETE CASCADE,
  item      text NOT NULL CHECK (item ~ '^[a-z][a-z_]{1,23}$'),
  state     text NOT NULL DEFAULT 'done' CHECK (state IN ('done', 'undone')),
  at        timestamptz NOT NULL DEFAULT now(),
  by_user   uuid REFERENCES profiles (id) ON DELETE SET NULL,
  UNIQUE (ticket_id, item)
);
CREATE INDEX IF NOT EXISTS idx_event_day_marks_event_at ON event_day_marks (event_id, at);

CREATE TABLE IF NOT EXISTS event_day_log (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id  uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  ticket_id uuid NOT NULL REFERENCES tickets (id) ON DELETE CASCADE,
  item      text NOT NULL CHECK (item ~ '^[a-z][a-z_]{1,23}$'),
  action    text NOT NULL CHECK (action IN ('done', 'undo', 'refused')),
  note      text CHECK (char_length(note) <= 200),
  device_id text CHECK (char_length(device_id) <= 64),
  by_user   uuid REFERENCES profiles (id) ON DELETE SET NULL,
  at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_event_day_log_event_at  ON event_day_log (event_id, at);
CREATE INDEX IF NOT EXISTS idx_event_day_log_ticket_at ON event_day_log (ticket_id, at DESC);

-- Append-only for everyone except staff sessions (same rule as organizer_audit_log, 0039).
CREATE OR REPLACE FUNCTION protect_event_day_log()
RETURNS trigger AS $$
BEGIN
  IF NOT is_staff_session() THEN
    RAISE EXCEPTION 'the event day log is append-only' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

CREATE OR REPLACE TRIGGER protect_event_day_log_trg
  BEFORE UPDATE OR DELETE ON event_day_log FOR EACH ROW EXECUTE FUNCTION protect_event_day_log();

ALTER TABLE event_day_marks ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_day_log   ENABLE ROW LEVEL SECURITY;
-- No policies: only the backend (service role, which bypasses RLS) reads or writes these tables.
REVOKE ALL ON event_day_marks FROM anon, authenticated;
REVOKE ALL ON event_day_log   FROM anon, authenticated;

COMMIT;
