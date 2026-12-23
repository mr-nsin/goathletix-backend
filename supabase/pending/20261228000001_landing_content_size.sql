-- GA-074 website builder: added sections and extra pages need more than the 8 KB the first landing SQL allowed.
-- NOT APPLIED. Apply after 20261224000003 from the Supabase dashboard SQL editor. Idempotent: safe to run twice.
-- No data is changed: only the size check on the two landing columns is replaced with a larger one (48 KB; the API
-- itself stops at 32 KB). Until it runs, saving a page above 8 KB is refused with a plain message.

BEGIN;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'event_settings' AND column_name = 'landing') THEN
    ALTER TABLE event_settings DROP CONSTRAINT IF EXISTS event_settings_landing_object_check;
    ALTER TABLE event_settings
      ADD CONSTRAINT event_settings_landing_object_check
      CHECK (landing IS NULL OR (jsonb_typeof(landing) = 'object' AND pg_column_size(landing) <= 49152));
  END IF;
END $$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'organizers' AND column_name = 'landing_defaults') THEN
    ALTER TABLE organizers DROP CONSTRAINT IF EXISTS organizers_landing_defaults_object_check;
    ALTER TABLE organizers
      ADD CONSTRAINT organizers_landing_defaults_object_check
      CHECK (landing_defaults IS NULL OR (jsonb_typeof(landing_defaults) = 'object' AND pg_column_size(landing_defaults) <= 49152));
  END IF;
END $$;

COMMIT;
