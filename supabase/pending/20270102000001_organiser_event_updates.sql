-- Updates an organiser posts for people who are booked (reporting time, parking, race-day checklist).
-- They are shown on the ticket page (/t/<token>). Additive and safe to run again. NOT APPLIED.

BEGIN;

CREATE TABLE IF NOT EXISTS event_updates (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id uuid NOT NULL REFERENCES organizers (id) ON DELETE CASCADE,
  event_id     uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  title        text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  body         text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  created_by   uuid,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_event_updates_event ON event_updates (event_id, created_at DESC);

-- Server only: row level security on, no policy.
ALTER TABLE event_updates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON event_updates FROM anon, authenticated;

COMMIT;
