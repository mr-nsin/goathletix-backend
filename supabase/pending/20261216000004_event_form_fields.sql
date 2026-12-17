-- GA-071: two small additions for the organiser event form. Additive and idempotent. No DROP, TRUNCATE or DELETE.
-- NOT in supabase/migrations on purpose: the owner applies it from the Supabase SQL editor. NOT APPLIED.
-- Until it is applied the API saves everything else: a question's "show only if" rule and the event-day station list are
-- dropped (the form tells the organiser). Rollback hint (comments only): -- ALTER TABLE event_form_fields DROP COLUMN show_if;
-- ALTER TABLE event_settings DROP COLUMN event_day_stations;

BEGIN;

-- 1. A question shown only after a given answer to an earlier question: {"field_key": "...", "op": "is" | "isnot", "value": "..."}.
ALTER TABLE IF EXISTS event_form_fields
  ADD COLUMN IF NOT EXISTS show_if jsonb;

DO $$ BEGIN
  ALTER TABLE event_form_fields ADD CONSTRAINT event_form_fields_show_if_shape CHECK (
    show_if IS NULL
    OR (jsonb_typeof(show_if) = 'object'
        AND show_if ? 'field_key'
        AND show_if ->> 'op' IN ('is', 'isnot')));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. Event-day stations this event runs (slugs such as checkin, kit, medal, refresh); the API checks the slug format.
ALTER TABLE IF EXISTS event_settings
  ADD COLUMN IF NOT EXISTS event_day_stations text[] NOT NULL DEFAULT '{}';

COMMIT;
