-- Winner verification: an event can require the organiser to verify results before they are public or certified.
-- Additive and safe to run again. NOT APPLIED: run in the Supabase SQL editor.

BEGIN;

ALTER TABLE events_results ADD COLUMN IF NOT EXISTS verified_at timestamptz;
ALTER TABLE events_results ADD COLUMN IF NOT EXISTS verified_by uuid;
ALTER TABLE event_settings ADD COLUMN IF NOT EXISTS verify_winners boolean NOT NULL DEFAULT false;

COMMIT;
