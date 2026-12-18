-- Registration lifecycle (GA-071 WP2): confirm a booking, and give back the seats of abandoned paid orders.
-- Two service-role functions the API prefers. Until they are applied the API does the same with plain updates (and logs once), so
-- this file improves atomicity; nothing breaks without it.
--   confirm_order_tickets(order, ticket?)       reserved tickets -> confirmed (waiver stamp included, hold cleared), order -> paid when
--                                               no ticket of it is still reserved. One ticket when p_ticket is given (mark paid).
--   release_expired_reservations(event?, limit) reserved tickets whose reserved_until has passed -> cancelled (the ticket-count trigger
--                                               frees the seat); an order left with no open ticket -> cancelled. Tickets with no
--                                               reserved_until (organiser's own pending entries, older bookings) are never touched.
-- Additive and idempotent. No DROP, TRUNCATE or DELETE statements. NOT APPLIED: run it from the Supabase dashboard SQL editor.
-- Rollback hint (comments only):
--   -- DROP FUNCTION confirm_order_tickets(uuid, uuid); DROP FUNCTION release_expired_reservations(uuid, integer);

BEGIN;

CREATE OR REPLACE FUNCTION confirm_order_tickets(p_order uuid, p_ticket uuid DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  n integer;
BEGIN
  -- tickets_confirmed_needs_waiver (0023): a confirmed ticket must carry waiver_accepted_at.
  UPDATE tickets SET waiver_accepted_at = now()
   WHERE order_id = p_order AND status = 'reserved' AND waiver_accepted_at IS NULL
     AND (p_ticket IS NULL OR id = p_ticket);

  UPDATE tickets SET status = 'confirmed', reserved_until = NULL
   WHERE order_id = p_order AND status = 'reserved' AND (p_ticket IS NULL OR id = p_ticket);
  GET DIAGNOSTICS n = ROW_COUNT;

  IF NOT EXISTS (SELECT 1 FROM tickets WHERE order_id = p_order AND status = 'reserved') THEN
    UPDATE orders SET status = 'paid', paid_at = coalesce(paid_at, now())
     WHERE id = p_order AND status = 'pending_payment';
  END IF;
  RETURN n;
END;
$$;

CREATE OR REPLACE FUNCTION release_expired_reservations(p_event uuid DEFAULT NULL, p_limit integer DEFAULT 500)
RETURNS integer
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  n        integer;
  v_orders uuid[];
BEGIN
  WITH expired AS (
    SELECT id FROM tickets
     WHERE status = 'reserved' AND reserved_until IS NOT NULL AND reserved_until < now()
       AND (p_event IS NULL OR event_id = p_event)
     ORDER BY reserved_until
     LIMIT greatest(coalesce(p_limit, 500), 1)
     FOR UPDATE SKIP LOCKED
  ), upd AS (
    UPDATE tickets t SET status = 'cancelled', reserved_until = NULL
      FROM expired e WHERE t.id = e.id
    RETURNING t.order_id
  )
  SELECT coalesce(array_agg(DISTINCT order_id), '{}'::uuid[]), count(*)::int INTO v_orders, n FROM upd;

  IF n > 0 THEN
    UPDATE orders o SET status = 'cancelled', cancelled_at = now()
     WHERE o.id = ANY (v_orders) AND o.status = 'pending_payment'
       AND NOT EXISTS (SELECT 1 FROM tickets t WHERE t.order_id = o.id AND t.status IN ('reserved', 'confirmed', 'checked_in'));
  END IF;
  RETURN n;
END;
$$;

REVOKE ALL ON FUNCTION confirm_order_tickets(uuid, uuid)            FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION release_expired_reservations(uuid, integer)  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION confirm_order_tickets(uuid, uuid)           TO service_role;
GRANT EXECUTE ON FUNCTION release_expired_reservations(uuid, integer) TO service_role;

COMMIT;
