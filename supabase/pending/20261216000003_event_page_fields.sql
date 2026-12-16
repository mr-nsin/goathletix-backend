  -- GA-071: list-like landing-page sections saved by the organiser event form. Additive and idempotent.
  -- NOT in supabase/migrations on purpose: the owner applies it from the Supabase SQL editor.
  -- Until it is applied, OrganiserEventsService saves every other field and reports these names in `unsaved_fields`.
  -- The public event page still reads schedule/sponsors/prizes/documents from event_schedule_items, event_sponsors,
  -- event_awards and event_resources; reading these columns there is a follow-up.
  ALTER TABLE IF EXISTS events
    ADD COLUMN IF NOT EXISTS schedule_items   jsonb NOT NULL DEFAULT '[]',  -- [{day, time, title, detail}]
    ADD COLUMN IF NOT EXISTS sponsor_items    jsonb NOT NULL DEFAULT '[]',  -- [{name, tier, logo_url, url}]
    ADD COLUMN IF NOT EXISTS prize_items      jsonb NOT NULL DEFAULT '[]',  -- [{rank, category, prize, value}]
    ADD COLUMN IF NOT EXISTS document_items   jsonb NOT NULL DEFAULT '[]',  -- [{type, title, url}]
    ADD COLUMN IF NOT EXISTS gallery_items    jsonb NOT NULL DEFAULT '[]',  -- [{url, caption, credit, year, cover}]
    ADD COLUMN IF NOT EXISTS venue_extras     jsonb NOT NULL DEFAULT '{}',  -- {how_to_reach, parking, transport, nearest, landmark, lat, lng}
    ADD COLUMN IF NOT EXISTS inclusion_extras jsonb NOT NULL DEFAULT '{}';  -- {included, amenities, excludes, custom, amenities_other, women_safety_other}
  
  DO $$ BEGIN
    ALTER TABLE events ADD CONSTRAINT events_page_lists_are_arrays CHECK (
      jsonb_typeof(schedule_items) = 'array' AND jsonb_typeof(sponsor_items) = 'array'
      AND jsonb_typeof(prize_items) = 'array' AND jsonb_typeof(document_items) = 'array'
      AND jsonb_typeof(gallery_items) = 'array'
      AND jsonb_typeof(venue_extras) = 'object' AND jsonb_typeof(inclusion_extras) = 'object');
  EXCEPTION WHEN duplicate_object THEN NULL; END $$;
