-- Reminder emails before an event. Additive and idempotent. Only the server (service role) reads or writes these tables.
CREATE TABLE IF NOT EXISTS public.event_reminders (
  event_id uuid PRIMARY KEY REFERENCES public.events (id) ON DELETE CASCADE,
  organizer_id uuid NOT NULL REFERENCES public.organizers (id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  days smallint[] NOT NULL DEFAULT '{}' CHECK (cardinality(days) <= 3),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.event_reminders ENABLE ROW LEVEL SECURITY;

-- One row per entry, chosen day and event date. The unique key is what stops a second send, also with several
-- servers or after the address on the entry changes. No address is stored.
CREATE TABLE IF NOT EXISTS public.event_reminder_sends (
  claim_key text PRIMARY KEY,
  event_id uuid NOT NULL REFERENCES public.events (id) ON DELETE CASCADE,
  ticket_id uuid NOT NULL REFERENCES public.tickets (id) ON DELETE CASCADE,
  days_before smallint NOT NULL,
  status text NOT NULL CHECK (status IN ('sending', 'sent', 'failed', 'skipped', 'opted_out')),
  attempts smallint NOT NULL DEFAULT 0,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_event_reminder_sends_event ON public.event_reminder_sends (event_id, days_before);
ALTER TABLE public.event_reminder_sends ENABLE ROW LEVEL SECURITY;

-- One pending name request per entry. Skipped, with a notice, if the table already holds two for one entry: close
-- the extra ones in the organiser screen and run this file again.
DO $$
BEGIN
  IF to_regclass('public.registration_change_requests') IS NULL THEN
    RETURN;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.registration_change_requests
    WHERE kind = 'name' AND status = 'pending'
    GROUP BY ticket_id HAVING count(*) > 1
  ) THEN
    RAISE NOTICE 'uq_change_requests_pending_name not created: some entries have two pending name requests';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS uq_change_requests_pending_name
      ON public.registration_change_requests (ticket_id) WHERE kind = 'name' AND status = 'pending';
  END IF;
END $$;
