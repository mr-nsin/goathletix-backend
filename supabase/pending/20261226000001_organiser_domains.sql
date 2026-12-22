-- GA-074 phase 3: custom domains for organisers (and optionally one event).
-- NOT APPLIED. Apply from the Supabase dashboard SQL editor. Additive and idempotent: safe to run twice.
-- No destructive statements. Until it runs, the API answers setup_needed and no custom host resolves.
-- RLS is on with no policy, so the browser keys cannot read or write. The API uses the service key.

BEGIN;

CREATE TABLE IF NOT EXISTS organiser_domains (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id       uuid NOT NULL REFERENCES organizers(id) ON DELETE CASCADE,
  event_id           uuid REFERENCES events(id) ON DELETE CASCADE,
  -- ASCII (punycode) form, lower case, no port, no trailing dot.
  hostname           text NOT NULL,
  verification_token text NOT NULL,
  status             text NOT NULL DEFAULT 'pending',
  last_error         text,
  verified_at        timestamptz,
  last_checked_at    timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT organiser_domains_hostname_key UNIQUE (hostname),
  CONSTRAINT organiser_domains_hostname_check CHECK (hostname = lower(hostname) AND char_length(hostname) BETWEEN 4 AND 253),
  CONSTRAINT organiser_domains_status_check CHECK (status IN ('pending', 'verifying', 'verified', 'active', 'failed'))
);

CREATE INDEX IF NOT EXISTS idx_organiser_domains_organizer ON organiser_domains (organizer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_organiser_domains_event ON organiser_domains (event_id) WHERE event_id IS NOT NULL;

ALTER TABLE organiser_domains ENABLE ROW LEVEL SECURITY;

COMMIT;
