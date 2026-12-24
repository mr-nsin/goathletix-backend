-- "Ask the organiser" (GA-076 item 6): questions sent from an event page, read by the organiser team.
-- NOT APPLIED. Run from the Supabase dashboard SQL editor. Additive and idempotent. No DROP, no TRUNCATE.
-- Holds personal data (name, email): RLS on with NO policy, so only the backend (service role) can read or write it.

BEGIN;

CREATE TABLE IF NOT EXISTS public.organiser_questions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id uuid NOT NULL REFERENCES public.organizers (id) ON DELETE CASCADE,
  event_id     uuid NOT NULL REFERENCES public.events (id) ON DELETE CASCADE,
  name         text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  email        text NOT NULL CHECK (char_length(email) <= 160),
  message      text NOT NULL CHECK (char_length(message) BETWEEN 5 AND 1000),
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'answered')),
  answered_at  timestamptz,
  answered_by  uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_organiser_questions_org ON public.organiser_questions (organizer_id, status, created_at DESC);

ALTER TABLE public.organiser_questions ENABLE ROW LEVEL SECURITY;

COMMIT;
