-- GA-071 WP4: event lifecycle (cancel, postpone). Additive and idempotent. NOT in supabase/migrations on purpose;
-- the owner applies it from the Supabase SQL editor. The API works without it: the status itself (events.status,
-- which already allows upcoming, closed, completed, cancelled and postponed) is saved either way, and the reason,
-- time and original date are kept in the organiser audit log until these columns exist.
ALTER TABLE IF EXISTS events
  ADD COLUMN IF NOT EXISTS cancel_reason            text CHECK (cancel_reason IS NULL OR char_length(cancel_reason) <= 500),
  ADD COLUMN IF NOT EXISTS cancelled_at             timestamptz,
  ADD COLUMN IF NOT EXISTS original_start_date      date,
  ADD COLUMN IF NOT EXISTS sales_open_when_postponed boolean NOT NULL DEFAULT false;
