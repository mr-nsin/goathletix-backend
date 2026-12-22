-- GA-074 phase 1: per-event landing page configuration (template, theme, hero, section order, button text, footer links).
-- NOT APPLIED. Apply from the Supabase dashboard SQL editor. Additive and idempotent: safe to run twice.
-- No destructive statements. Until it runs, the API answers landing = null and every event page renders the Classic look.
-- Row level security stays as it is: event_settings and organizers already have RLS on; this adds no policy,
-- so the browser keys cannot read or write the column. The API uses the service key and validates every write.

BEGIN;

-- One validated JSON document per event. NULL = Classic (today's page). Size is capped to 8 KB by the API.
ALTER TABLE IF EXISTS event_settings
  ADD COLUMN IF NOT EXISTS landing jsonb;

DO $$ BEGIN
  IF to_regclass('public.event_settings') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'event_settings_landing_object_check') THEN
    ALTER TABLE event_settings
      ADD CONSTRAINT event_settings_landing_object_check
      CHECK (landing IS NULL OR (jsonb_typeof(landing) = 'object' AND pg_column_size(landing) <= 8192));
  END IF;
END $$;

-- Optional organiser-level default (phase 2 reads it; phase 1 only stores the column).
ALTER TABLE IF EXISTS organizers
  ADD COLUMN IF NOT EXISTS landing_defaults jsonb;

DO $$ BEGIN
  IF to_regclass('public.organizers') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'organizers_landing_defaults_object_check') THEN
    ALTER TABLE organizers
      ADD CONSTRAINT organizers_landing_defaults_object_check
      CHECK (landing_defaults IS NULL OR (jsonb_typeof(landing_defaults) = 'object' AND pg_column_size(landing_defaults) <= 8192));
  END IF;
END $$;

COMMIT;
