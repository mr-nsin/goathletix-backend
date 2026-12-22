-- GA-074 phase 4: A/B test of a landing page (hero style, register button text). Daily totals per event and version only:
-- no cookie, no IP, no visitor id, no person.
-- NOT APPLIED. Apply from the Supabase dashboard SQL editor. Additive and idempotent: safe to run twice.
-- No destructive statements. Until it runs, the public counter still answers 204 and the editor says results are not switched on.

BEGIN;

CREATE TABLE IF NOT EXISTS landing_experiment_counts (
  event_id        uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  day             date NOT NULL,                       -- the Indian calendar day
  variant         text NOT NULL CHECK (variant IN ('a', 'b')),
  views           integer NOT NULL DEFAULT 0 CHECK (views >= 0),
  register_clicks integer NOT NULL DEFAULT 0 CHECK (register_clicks >= 0),
  PRIMARY KEY (event_id, day, variant)
);

-- The API uses the service key. RLS on with no policy keeps the browser (anon and signed-in keys) out.
ALTER TABLE landing_experiment_counts ENABLE ROW LEVEL SECURITY;

-- One atomic upsert-increment so two visits at the same moment are both counted.
CREATE OR REPLACE FUNCTION record_landing_experiment(p_event_id uuid, p_variant text, p_kind text)
RETURNS void
LANGUAGE sql
AS $$
  INSERT INTO landing_experiment_counts (event_id, day, variant, views, register_clicks)
  VALUES (
    p_event_id,
    (now() AT TIME ZONE 'Asia/Kolkata')::date,
    p_variant,
    CASE WHEN p_kind = 'view' THEN 1 ELSE 0 END,
    CASE WHEN p_kind = 'register' THEN 1 ELSE 0 END
  )
  ON CONFLICT (event_id, day, variant) DO UPDATE SET
    views = landing_experiment_counts.views + EXCLUDED.views,
    register_clicks = landing_experiment_counts.register_clicks + EXCLUDED.register_clicks;
$$;

REVOKE ALL ON FUNCTION record_landing_experiment(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION record_landing_experiment(uuid, text, text) TO service_role;

COMMIT;
