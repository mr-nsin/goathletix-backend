-- Approval-based entry and on-spot registration.
-- Applied 2026-12-28 from the Supabase dashboard SQL editor. Additive and idempotent. No DROP, no TRUNCATE.
-- event_applications holds personal data and both tables hold private link tokens: RLS on with NO policy, so only the
-- backend (service role) can read or write them.

BEGIN;

CREATE TABLE IF NOT EXISTS public.event_applications (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id    uuid NOT NULL REFERENCES public.events (id) ON DELETE CASCADE,
  category_id uuid REFERENCES public.event_categories (id) ON DELETE SET NULL,
  name        text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  email       text NOT NULL CHECK (char_length(email) <= 160 AND email = lower(email)),
  phone       text NOT NULL CHECK (char_length(phone) <= 20),
  note        text CHECK (char_length(note) <= 500),
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  token       text NOT NULL UNIQUE CHECK (char_length(token) >= 32),
  order_id    uuid REFERENCES public.orders (id) ON DELETE SET NULL,
  decided_at  timestamptz,
  decided_by  uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- One open or approved application per person per event; a rejected person may apply again.
CREATE UNIQUE INDEX IF NOT EXISTS event_applications_one_per_email
  ON public.event_applications (event_id, email) WHERE status <> 'rejected';
CREATE INDEX IF NOT EXISTS idx_event_applications_event
  ON public.event_applications (event_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.event_onspot (
  event_id   uuid PRIMARY KEY REFERENCES public.events (id) ON DELETE CASCADE,
  token      text NOT NULL CHECK (char_length(token) >= 32),
  enabled    boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.event_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_onspot ENABLE ROW LEVEL SECURITY;

COMMIT;
