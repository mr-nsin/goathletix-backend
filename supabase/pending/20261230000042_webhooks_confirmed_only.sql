-- Webhooks: announce a registration when it is confirmed (free, or marked paid), not while it is an unpaid hold, and
-- announce a cancellation only for an entry that had been confirmed.
-- Run by the owner 2026-12-28 from the Supabase dashboard SQL editor, after 20261230000030. Replaces one function; idempotent.

BEGIN;

CREATE OR REPLACE FUNCTION public.queue_webhook_deliveries()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_type text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status::text NOT IN ('confirmed', 'checked_in') THEN
      RETURN NEW;
    END IF;
    v_type := 'registration.created';
  ELSIF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  ELSIF NEW.status::text = 'confirmed' AND OLD.status::text IN ('reserved', 'cancelled') THEN
    -- Not 'checked_in' -> 'confirmed': that is a check-in being undone.
    v_type := 'registration.created';
  ELSIF NEW.status::text = 'cancelled' AND OLD.status::text IN ('confirmed', 'checked_in') THEN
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

COMMIT;
