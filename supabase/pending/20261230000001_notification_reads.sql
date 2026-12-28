-- GA-077 item 1: how far each team member has read the organiser header bell.
-- NOT APPLIED. Run from the Supabase dashboard SQL editor. Additive and idempotent. No DROP, no TRUNCATE.
-- RLS on with NO policy: only the backend (service role) reads or writes it.
-- Until applied, the bell still works and the read mark is kept in the browser only.

BEGIN;

CREATE TABLE IF NOT EXISTS public.organiser_notification_reads (
  organizer_id uuid NOT NULL REFERENCES public.organizers (id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  read_before  timestamptz NOT NULL,
  PRIMARY KEY (organizer_id, user_id)
);

ALTER TABLE public.organiser_notification_reads ENABLE ROW LEVEL SECURITY;

COMMIT;
