-- GA-077 stream D: a series belongs to one organiser. event_series and events.series_id come from migration 20260916000007.
-- Additive and idempotent.

BEGIN;

ALTER TABLE IF EXISTS event_series
  ADD COLUMN IF NOT EXISTS organizer_id uuid REFERENCES organizers (id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_event_series_organizer ON event_series (organizer_id) WHERE organizer_id IS NOT NULL;
ALTER TABLE IF EXISTS event_series ENABLE ROW LEVEL SECURITY;

COMMIT;
