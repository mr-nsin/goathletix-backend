-- Event page click counters (organiser Insights). Daily totals only: no cookie, no IP, no user id, no person.
-- NOT APPLIED. Apply from the Supabase dashboard SQL editor. Additive and idempotent: safe to run twice.
-- No DROP, no TRUNCATE, no unqualified DELETE. The API answers 204 and the Insights screen says "not switched on yet"
-- until this runs.
--
-- Rollback hint (comments only): -- DROP FUNCTION record_event_click(uuid, text); DROP TABLE event_click_counts;

BEGIN;

CREATE TABLE IF NOT EXISTS event_click_counts (
  event_id uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  day      date NOT NULL,                       -- the Indian calendar day of the click
  kind     text NOT NULL CHECK (kind IN ('register', 'share', 'calendar', 'contact', 'ref_arrival')),
  count    integer NOT NULL DEFAULT 0 CHECK (count >= 0),
  PRIMARY KEY (event_id, day, kind)
);

CREATE INDEX IF NOT EXISTS idx_event_click_counts_day ON event_click_counts (day);

-- The API uses the service key. RLS on with no policy keeps the browser (anon and signed-in keys) out.
ALTER TABLE event_click_counts ENABLE ROW LEVEL SECURITY;

-- One atomic upsert-increment so two clicks at the same moment are both counted.
CREATE OR REPLACE FUNCTION record_event_click(p_event_id uuid, p_kind text)
RETURNS void
LANGUAGE sql
AS $$
  INSERT INTO event_click_counts (event_id, day, kind, count)
  VALUES (p_event_id, (now() AT TIME ZONE 'Asia/Kolkata')::date, p_kind, 1)
  ON CONFLICT (event_id, day, kind) DO UPDATE SET count = event_click_counts.count + 1;
$$;

REVOKE ALL ON FUNCTION record_event_click(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION record_event_click(uuid, text) TO service_role;

COMMIT;
