-- GA-072 items 2 and 6: booking-confirmation look per event, and post-booking feedback.
-- NOT APPLIED. Apply from the Supabase dashboard SQL editor. Additive and idempotent: safe to run twice.
-- No destructive statements. Until it runs, the code answers the classic look and
-- feedback saves as { saved: false } (the booking confirmation is never affected).

BEGIN;

-- 1. Which confirmation screen participants see after booking this event.
ALTER TABLE IF EXISTS event_settings
  ADD COLUMN IF NOT EXISTS confirmation_template text NOT NULL DEFAULT 'classic';

DO $$ BEGIN
  IF to_regclass('public.event_settings') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'event_settings_confirmation_template_check') THEN
    ALTER TABLE event_settings
      ADD CONSTRAINT event_settings_confirmation_template_check
      CHECK (confirmation_template IN ('classic', 'pass', 'compact', 'celebration'));
  END IF;
END $$;

-- 2. One rating (1-5) and an optional short comment per ticket, left right after booking.
CREATE TABLE IF NOT EXISTS booking_feedbacks (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id  uuid NOT NULL UNIQUE REFERENCES tickets (id) ON DELETE CASCADE,
  event_id   uuid NOT NULL,
  user_id    uuid,
  rating     smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment    text CHECK (comment IS NULL OR char_length(comment) <= 300),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_booking_feedbacks_event ON booking_feedbacks (event_id, created_at DESC);

-- The API uses the service key. RLS on with no policy keeps the browser (anon and signed-in keys) out.
ALTER TABLE booking_feedbacks ENABLE ROW LEVEL SECURITY;

COMMIT;
