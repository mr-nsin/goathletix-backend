-- GA-077 (stream B): drawn courses, and the organiser's venue pin in the "near me" search.
-- Idempotent and additive. No new table, so the existing RLS on events applies. events.slug and its
-- unique index already exist (20260916000007); nothing is needed for the custom event link.

ALTER TABLE IF EXISTS events
  ADD COLUMN IF NOT EXISTS courses jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE IF EXISTS events DROP CONSTRAINT IF EXISTS events_courses_shape;
ALTER TABLE IF EXISTS events
  ADD CONSTRAINT events_courses_shape CHECK (
    jsonb_typeof(courses) = 'array'
    AND jsonb_array_length(courses) <= 10
    AND octet_length(courses::text) <= 200000
  );

-- The pin is saved in events.venue_extras {lat, lng} (already applied). Copy it to geo_location so the
-- distance search uses the venue instead of the city centre. A bad value is ignored, never an error.
CREATE OR REPLACE FUNCTION set_event_geo_from_venue_pin()
RETURNS trigger AS $$
DECLARE
  v_lat text := NEW.venue_extras ->> 'lat';
  v_lng text := NEW.venue_extras ->> 'lng';
BEGIN
  IF v_lat ~ '^-?[0-9]{1,2}(\.[0-9]+)?$' AND v_lng ~ '^-?[0-9]{1,3}(\.[0-9]+)?$'
     AND abs(v_lat::double precision) <= 90 AND abs(v_lng::double precision) <= 180 THEN
    NEW.geo_location := ST_SetSRID(ST_MakePoint(v_lng::double precision, v_lat::double precision), 4326)::geography;
    NEW.geo_precision := 'venue';
  ELSIF TG_OP = 'UPDATE' AND (OLD.venue_extras ->> 'lat') IS NOT NULL THEN
    -- The pin was removed: go back to the city centre.
    NEW.geo_location := (
      SELECT ST_SetSRID(ST_MakePoint(c.longitude, c.latitude), 4326)::geography
      FROM cities c
      WHERE lower(c.name) = lower(NEW.city) AND lower(c.state) = lower(NEW.state) AND c.latitude IS NOT NULL
      LIMIT 1
    );
    NEW.geo_precision := CASE WHEN NEW.geo_location IS NULL THEN NULL ELSE 'city' END;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, extensions, pg_temp;

-- Named to run before fill_event_geo_from_city_trg (triggers fire in name order).
DROP TRIGGER IF EXISTS a_set_event_geo_from_venue_pin_trg ON events;
CREATE TRIGGER a_set_event_geo_from_venue_pin_trg
  BEFORE INSERT OR UPDATE OF venue_extras ON events
  FOR EACH ROW EXECUTE FUNCTION set_event_geo_from_venue_pin();
