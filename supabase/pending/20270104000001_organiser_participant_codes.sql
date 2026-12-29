-- One-time email codes and short sessions for the participant self-service page (/my-entries).
-- Additive and idempotent. Only the server (service role) reads or writes these tables. Codes and tokens are stored hashed.
CREATE TABLE IF NOT EXISTS public.participant_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email_hash text NOT NULL,
  salt text NOT NULL,
  code_hash text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_participant_codes_email ON public.participant_codes (email_hash, created_at DESC);
ALTER TABLE public.participant_codes ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.participant_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,
  email text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.participant_sessions ENABLE ROW LEVEL SECURITY;
