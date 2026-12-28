-- GA-077 stream D: outgoing webhooks. Additive and idempotent. No DROP TABLE, TRUNCATE or DELETE.
-- RLS is on with no policies: only the backend (service role) reads or writes these tables. The signing secret is
-- stored because every delivery is signed with it.

BEGIN;

CREATE TABLE IF NOT EXISTS organiser_webhooks (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id uuid NOT NULL REFERENCES organizers (id) ON DELETE CASCADE,
  url          text NOT NULL CHECK (url ~ '^https://' AND char_length(url) <= 500),
  events       text[] NOT NULL CHECK (cardinality(events) BETWEEN 1 AND 3
                 AND events <@ ARRAY['registration.created', 'registration.cancelled', 'checkin']::text[]),
  secret       text NOT NULL,
  is_active    boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_webhooks_organizer ON organiser_webhooks (organizer_id);

CREATE TABLE IF NOT EXISTS organiser_webhook_deliveries (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  webhook_id      uuid NOT NULL REFERENCES organiser_webhooks (id) ON DELETE CASCADE,
  organizer_id    uuid NOT NULL REFERENCES organizers (id) ON DELETE CASCADE,
  event_type      text NOT NULL,
  payload         jsonb NOT NULL,
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'delivered', 'failed')),
  attempts        smallint NOT NULL DEFAULT 0,
  response_status integer,
  error           text,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  claimed_at      timestamptz,
  delivered_at    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_due ON organiser_webhook_deliveries (next_attempt_at) WHERE status IN ('pending', 'sending');
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_log ON organiser_webhook_deliveries (webhook_id, created_at DESC);

ALTER TABLE organiser_webhooks            ENABLE ROW LEVEL SECURITY;
ALTER TABLE organiser_webhook_deliveries  ENABLE ROW LEVEL SECURITY;

-- Queues a delivery for every ticket change, whichever code path made it. A failure here never fails the booking.
CREATE OR REPLACE FUNCTION public.queue_webhook_deliveries()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_type text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_type := 'registration.created';
  ELSIF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  ELSIF NEW.status::text = 'cancelled' THEN
    v_type := 'registration.cancelled';
  ELSIF NEW.status::text = 'checked_in' THEN
    v_type := 'checkin';
  ELSE
    RETURN NEW;
  END IF;

  BEGIN
    INSERT INTO organiser_webhook_deliveries (webhook_id, organizer_id, event_type, payload)
    SELECT w.id, w.organizer_id, v_type, jsonb_build_object(
             'event_id', NEW.event_id, 'event_name', e.event_name, 'ticket_id', NEW.id,
             'order_id', NEW.order_id, 'category_id', NEW.category_id, 'status', NEW.status::text,
             'occurred_at', now())
      FROM events e
      JOIN organiser_webhooks w ON w.organizer_id = e.organizer_id
     WHERE e.id = NEW.event_id AND w.is_active AND v_type = ANY (w.events);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'queue_webhook_deliveries: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER queue_webhooks_on_ticket_insert
  AFTER INSERT ON tickets FOR EACH ROW EXECUTE FUNCTION public.queue_webhook_deliveries();
CREATE OR REPLACE TRIGGER queue_webhooks_on_ticket_status
  AFTER UPDATE OF status ON tickets FOR EACH ROW EXECUTE FUNCTION public.queue_webhook_deliveries();

COMMIT;
