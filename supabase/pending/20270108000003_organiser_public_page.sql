-- The design an organiser saves for their public page (/o/<slug>): the published page and the draft being worked on.
-- A table of its own because organizers rows are publicly readable and a draft must not be. Additive, safe to run
-- again. NOT APPLIED: run in the Supabase SQL editor.

BEGIN;

CREATE TABLE IF NOT EXISTS organiser_pages (
  organizer_id uuid PRIMARY KEY REFERENCES organizers (id) ON DELETE CASCADE,
  published    jsonb CHECK (published IS NULL OR pg_column_size(published) <= 65536),
  draft        jsonb CHECK (draft IS NULL OR pg_column_size(draft) <= 65536),
  updated_by   uuid,
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- Server only: row level security on, no policy.
ALTER TABLE organiser_pages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON organiser_pages FROM anon, authenticated;

COMMIT;
