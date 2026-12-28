-- GA-077 stream D: race photo links (links only, no uploads). Additive and idempotent.
-- RLS is on with no policies: only the backend (service role) reads or writes this table.

BEGIN;

CREATE TABLE IF NOT EXISTS event_photo_links (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id uuid NOT NULL REFERENCES organizers (id) ON DELETE CASCADE,
  event_id     uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  bib          text NOT NULL DEFAULT '' CHECK (char_length(bib) <= 20),   -- '' is a whole-gallery link
  url          text NOT NULL CHECK (url ~ '^https://' AND char_length(url) <= 500),
  label        text CHECK (label IS NULL OR char_length(label) <= 80),
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, bib, url)
);

ALTER TABLE event_photo_links ENABLE ROW LEVEL SECURITY;

COMMIT;
