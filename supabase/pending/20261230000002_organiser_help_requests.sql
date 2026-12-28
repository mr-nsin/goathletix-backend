-- GA-077 item 2: help and support requests an organiser sends to the GoAthletix team.
-- NOT APPLIED. Run from the Supabase dashboard SQL editor. Additive and idempotent. No DROP, no TRUNCATE.
-- RLS on with NO policy: only the backend (service role) reads or writes it.
-- The GoAthletix team answers by editing status and reply in the dashboard (there is no staff screen yet).

BEGIN;

CREATE TABLE IF NOT EXISTS public.organiser_help_requests (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id uuid NOT NULL REFERENCES public.organizers (id) ON DELETE CASCADE,
  created_by   uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  category     text NOT NULL CHECK (category IN ('event', 'registrations', 'payments', 'account', 'bug', 'other')),
  subject      text NOT NULL CHECK (char_length(subject) BETWEEN 3 AND 120),
  message      text NOT NULL CHECK (char_length(message) BETWEEN 10 AND 2000),
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved')),
  reply        text CHECK (reply IS NULL OR char_length(reply) <= 4000),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_help_requests_org ON public.organiser_help_requests (organizer_id, created_at DESC);

CREATE OR REPLACE TRIGGER update_organiser_help_requests_modtime
  BEFORE UPDATE ON public.organiser_help_requests FOR EACH ROW EXECUTE FUNCTION update_modified_column();

ALTER TABLE public.organiser_help_requests ENABLE ROW LEVEL SECURITY;

COMMIT;
