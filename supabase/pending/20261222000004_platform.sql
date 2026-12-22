-- Platform: organiser API keys (read-only scopes), supporting the /organiser/api-keys page.
-- NOT APPLIED. Apply from the Supabase dashboard SQL editor. Additive and idempotent: safe to run twice.
-- No DROP, no TRUNCATE, no unqualified DELETE. Code degrades to 503 "not set up yet" until the migration runs.
--
-- Integrations and participant-hub screens need no schema: integrations is a reference page, and
-- participant-hub reads from existing tickets/events.
--
-- Rollback hint (comments only): -- DROP TABLE organiser_api_keys;

BEGIN;

-- 1. API keys an organiser can issue to read their own events, participants or results through the API.
--    The plaintext key is shown once at creation and only its sha256 is kept. key_prefix (first 8 chars)
--    is kept for display so a key can be told apart without revealing it.
CREATE TABLE IF NOT EXISTS organiser_api_keys (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id uuid NOT NULL REFERENCES organizers (id) ON DELETE CASCADE,
  name        text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 80),
  key_hash    text NOT NULL,
  key_prefix  text NOT NULL CHECK (char_length(key_prefix) BETWEEN 4 AND 16),
  scopes      jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(scopes) = 'array'),
  created_by  uuid REFERENCES profiles (id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at  timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_organiser_api_keys_hash ON organiser_api_keys (key_hash);
CREATE INDEX IF NOT EXISTS idx_organiser_api_keys_org ON organiser_api_keys (organizer_id, created_at DESC);

-- The API uses the service key. RLS on with no policy keeps the browser (anon and signed-in keys) out.
ALTER TABLE organiser_api_keys ENABLE ROW LEVEL SECURITY;

COMMIT;
