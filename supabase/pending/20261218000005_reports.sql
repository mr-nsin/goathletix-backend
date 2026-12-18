-- GA-071 WP7: supporting indexes for the organiser sales report and the full participant export. Additive and idempotent
-- (CREATE INDEX IF NOT EXISTS only; no DROP, DELETE or TRUNCATE). NOT in supabase/migrations on purpose: the owner applies it
-- from the Supabase SQL editor. The reports work without it (they read the same tables, only slower on very large events).
-- Rollback hint (comments only):
--   -- DROP INDEX IF EXISTS idx_orders_event_status_paid; DROP INDEX IF EXISTS idx_answers_event_ticket;
CREATE INDEX IF NOT EXISTS idx_orders_event_status_paid
  ON orders (event_context_id, status, paid_at)
  WHERE event_context_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_answers_event_ticket
  ON registration_answers (event_id, ticket_id, field_key);
