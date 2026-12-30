-- GA-078: stock reservation for gear orders, ready for a buyer checkout (no checkout or payment exists yet).
-- Additive and idempotent. No new table. Run AFTER 20270109000001: this file replaces cancel_seller_order().
-- If 20270109000001 is ever run again, run this file again too.
--
-- Life of a hold (seller_orders.stock_state):
--   place_gear_order()  -> 'held'      reserved_qty + quantity
--   shipped             -> 'consumed'  stock_qty and reserved_qty - quantity
--   cancelled / expired -> 'released'  reserved_qty - quantity
--   returns                            no restock (the seller adjusts stock by hand)
-- A trigger on seller_orders does the last three, so every writer gets them, once.
-- NULL stock_state = the order never held stock: nothing is released or consumed for it.

ALTER TABLE seller_orders ADD COLUMN IF NOT EXISTS stock_state text
  CHECK (stock_state IN ('held', 'consumed', 'released'));
ALTER TABLE seller_orders ADD COLUMN IF NOT EXISTS cancel_reason text;
ALTER TABLE seller_orders ADD COLUMN IF NOT EXISTS cancelled_by uuid;
ALTER TABLE seller_orders ADD COLUMN IF NOT EXISTS refund_due_inr integer CHECK (refund_due_inr >= 0);

-- checkout_key: the buyer's idempotency key. stock_hold_until: set while payment is awaited, else NULL.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS checkout_key text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS stock_hold_until timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS orders_checkout_key_once ON orders (user_id, checkout_key)
  WHERE checkout_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_stock_hold ON orders (stock_hold_until)
  WHERE status = 'pending_payment' AND stock_hold_until IS NOT NULL;

-- The same rule as the API's stockStatusFrom().
CREATE OR REPLACE FUNCTION refresh_product_stock_status(p_products uuid[])
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE products p SET stock_status = s.status
    FROM (SELECT product_id,
                 CASE WHEN bool_and(stock_qty - reserved_qty <= 0) THEN 'out_of_stock'
                      WHEN bool_or(stock_qty - reserved_qty <= low_stock_threshold) THEN 'low'
                      ELSE 'in_stock' END AS status
            FROM product_variants
           WHERE is_active AND product_id = ANY (p_products)
           GROUP BY product_id) s
   WHERE p.id = s.product_id AND p.stock_status IS DISTINCT FROM s.status;
$$;

-- Moves one seller order's quantities. p_stock and p_reserved are -1, 0 or 1. Internal: only the triggers call it.
CREATE OR REPLACE FUNCTION move_seller_order_stock(p_seller_order uuid, p_stock integer, p_reserved integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  -- Locked in id order so two orders sharing variants cannot deadlock.
  PERFORM 1 FROM product_variants
    WHERE id IN (SELECT variant_id FROM order_items WHERE seller_order_id = p_seller_order)
    ORDER BY id FOR UPDATE;

  UPDATE product_variants v
     SET stock_qty    = GREATEST(0, v.stock_qty + p_stock * i.qty),
         reserved_qty = GREATEST(0, v.reserved_qty + p_reserved * i.qty)
    FROM (SELECT variant_id, sum(quantity)::int AS qty
            FROM order_items
           WHERE seller_order_id = p_seller_order AND variant_id IS NOT NULL
           GROUP BY variant_id) i
   WHERE v.id = i.variant_id;

  PERFORM refresh_product_stock_status(ARRAY(
    SELECT DISTINCT product_id FROM order_items
     WHERE seller_order_id = p_seller_order AND product_id IS NOT NULL));
END $$;

CREATE OR REPLACE FUNCTION settle_seller_order_stock()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.stock_state = 'held' THEN PERFORM move_seller_order_stock(OLD.id, 0, -1); END IF;
    RETURN OLD;
  END IF;

  NEW.stock_state := OLD.stock_state;   -- only this trigger changes it
  IF NEW.status IS NOT DISTINCT FROM OLD.status OR OLD.stock_state IS NULL THEN RETURN NEW; END IF;

  IF OLD.stock_state = 'released' THEN
    RAISE EXCEPTION 'a cancelled order cannot be reopened' USING ERRCODE = 'GA002';
  END IF;

  IF OLD.stock_state = 'held' THEN
    IF NEW.status = 'cancelled' THEN
      PERFORM move_seller_order_stock(OLD.id, 0, -1);
      NEW.stock_state := 'released';
    ELSE
      IF EXISTS (SELECT 1 FROM orders o WHERE o.id = OLD.order_id
                    AND o.status = 'pending_payment' AND o.stock_hold_until IS NOT NULL) THEN
        RAISE EXCEPTION 'this order is not paid yet' USING ERRCODE = 'GA001';
      END IF;
      IF NEW.status IN ('shipped', 'delivered') THEN
        PERFORM move_seller_order_stock(OLD.id, -1, -1);
        NEW.stock_state := 'consumed';
      END IF;
    END IF;
  -- The API puts an order back to packed when the tracking details could not be saved.
  ELSIF OLD.status = 'shipped' AND NEW.status IN ('pending', 'accepted', 'packed') THEN
    PERFORM move_seller_order_stock(OLD.id, 1, 1);
    NEW.stock_state := 'held';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS settle_seller_order_stock_trg ON seller_orders;
CREATE TRIGGER settle_seller_order_stock_trg
  BEFORE UPDATE OR DELETE ON seller_orders FOR EACH ROW EXECUTE FUNCTION settle_seller_order_stock();

-- Places a gear order and holds its stock, all or nothing. Prices come from the database.
-- p_items: [{"variant_id": uuid, "quantity": 1..20}]. Shipping, tax, discount and commission are 0 here
-- (listed prices are taken as tax inclusive); the checkout that adds them must keep the totals consistent.
-- Returns {result: placed | exists | invalid | unavailable | insufficient_stock, ...}.
CREATE OR REPLACE FUNCTION place_gear_order(
  p_user uuid, p_key text, p_items jsonb, p_address jsonb, p_hold_minutes integer DEFAULT 15)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_order  orders%ROWTYPE;
  v_lines  jsonb;
  v_ids    uuid[];
  v_bad    uuid[];
  v_total  integer;
  v_seller record;
  v_so     uuid;
BEGIN
  IF p_key IS NULL OR length(p_key) NOT BETWEEN 8 AND 100
     OR jsonb_typeof(p_items) IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_address) IS DISTINCT FROM 'object'
     OR NOT EXISTS (SELECT 1 FROM profiles WHERE id = p_user) THEN
    RETURN jsonb_build_object('result', 'invalid');
  END IF;
  IF jsonb_array_length(p_items) NOT BETWEEN 1 AND 50
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_items) e
                 WHERE coalesce(e ->> 'variant_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                    OR coalesce(e ->> 'quantity', '') !~ '^([1-9]|1[0-9]|20)$') THEN
    RETURN jsonb_build_object('result', 'invalid');
  END IF;

  -- A repeated or concurrent call with the same key waits here and then finds the first order.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user::text || ':' || p_key, 0));
  SELECT * INTO v_order FROM orders WHERE user_id = p_user AND checkout_key = p_key;
  IF FOUND THEN
    RETURN jsonb_build_object('result', 'exists', 'order_id', v_order.id, 'order_number', v_order.order_number,
      'status', v_order.status, 'total_inr', v_order.total_inr, 'hold_until', v_order.stock_hold_until);
  END IF;

  SELECT array_agg(DISTINCT (e ->> 'variant_id')::uuid) INTO v_ids FROM jsonb_array_elements(p_items) e;
  -- Every buyer of these variants queues here, so the availability read below cannot go stale.
  PERFORM 1 FROM product_variants WHERE id = ANY (v_ids) ORDER BY id FOR UPDATE;

  WITH wanted AS (
    SELECT (e ->> 'variant_id')::uuid AS variant_id, sum((e ->> 'quantity')::int)::int AS qty
      FROM jsonb_array_elements(p_items) e GROUP BY 1
  )
  SELECT jsonb_agg(jsonb_build_object(
           'variant_id', w.variant_id, 'qty', w.qty,
           'product_id', p.id, 'seller_id', p.seller_id, 'title', p.title, 'sku', v.sku, 'gst', p.gst_rate,
           'price', coalesce(v.price_inr, p.price_inr),
           'sellable', coalesce(v.is_active AND p.is_active AND p.review_status::text = 'approved'
                        AND p.purchase_mode = 'checkout' AND s.status::text = 'active'
                        AND coalesce(v.price_inr, p.price_inr) IS NOT NULL, false),
           'available', coalesce(v.stock_qty - v.reserved_qty, 0)))
    INTO v_lines
    FROM wanted w
    LEFT JOIN product_variants v ON v.id = w.variant_id
    LEFT JOIN products p ON p.id = v.product_id
    LEFT JOIN sellers s ON s.id = p.seller_id;

  SELECT array_agg((l ->> 'variant_id')::uuid) INTO v_bad
    FROM jsonb_array_elements(v_lines) l WHERE NOT (l ->> 'sellable')::boolean;
  IF v_bad IS NOT NULL THEN
    RETURN jsonb_build_object('result', 'unavailable', 'variants', to_jsonb(v_bad));
  END IF;
  SELECT array_agg((l ->> 'variant_id')::uuid) INTO v_bad
    FROM jsonb_array_elements(v_lines) l WHERE (l ->> 'qty')::int > (l ->> 'available')::int;
  IF v_bad IS NOT NULL THEN
    RETURN jsonb_build_object('result', 'insufficient_stock', 'variants', to_jsonb(v_bad));
  END IF;

  SELECT sum((l ->> 'qty')::int * (l ->> 'price')::int) INTO v_total FROM jsonb_array_elements(v_lines) l;

  INSERT INTO orders (user_id, order_kind, status, subtotal_inr, total_inr, shipping_address, checkout_key,
                      stock_hold_until)
  VALUES (p_user, 'merch', 'pending_payment', v_total, v_total, p_address, p_key,
          now() + make_interval(mins => LEAST(GREATEST(coalesce(p_hold_minutes, 15), 1), 60)))
  RETURNING * INTO v_order;

  FOR v_seller IN
    SELECT (l ->> 'seller_id')::uuid AS id, sum((l ->> 'qty')::int * (l ->> 'price')::int)::int AS subtotal
      FROM jsonb_array_elements(v_lines) l GROUP BY 1
  LOOP
    INSERT INTO seller_orders (order_id, seller_id, subtotal_inr, total_inr, shipping_address, stock_state)
    VALUES (v_order.id, v_seller.id, v_seller.subtotal, v_seller.subtotal, p_address, 'held')
    RETURNING id INTO v_so;

    INSERT INTO order_items (seller_order_id, product_id, variant_id, title_snapshot, sku_snapshot, quantity,
                             unit_price_inr, gst_rate, line_total_inr)
    SELECT v_so, (l ->> 'product_id')::uuid, (l ->> 'variant_id')::uuid, l ->> 'title', l ->> 'sku',
           (l ->> 'qty')::int, (l ->> 'price')::int, (l ->> 'gst')::numeric,
           (l ->> 'qty')::int * (l ->> 'price')::int
      FROM jsonb_array_elements(v_lines) l WHERE (l ->> 'seller_id')::uuid = v_seller.id;
  END LOOP;

  UPDATE product_variants v SET reserved_qty = v.reserved_qty + (l ->> 'qty')::int
    FROM jsonb_array_elements(v_lines) l WHERE v.id = (l ->> 'variant_id')::uuid;
  PERFORM refresh_product_stock_status(ARRAY(
    SELECT DISTINCT (l ->> 'product_id')::uuid FROM jsonb_array_elements(v_lines) l));

  RETURN jsonb_build_object('result', 'placed', 'order_id', v_order.id, 'order_number', v_order.order_number,
    'status', v_order.status, 'total_inr', v_order.total_inr, 'hold_until', v_order.stock_hold_until);
END $$;

-- For the future payment webhook: marks the order paid so the hold no longer expires. Safe to repeat.
CREATE OR REPLACE FUNCTION confirm_gear_order(p_order uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  o orders%ROWTYPE;
BEGIN
  SELECT * INTO o FROM orders WHERE id = p_order AND order_kind = 'merch' FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF o.paid_at IS NOT NULL THEN RETURN 'already_paid'; END IF;
  -- Money that arrives after the hold was released must be refunded by the caller.
  IF o.status <> 'pending_payment' THEN RETURN 'cancelled'; END IF;
  IF NOT EXISTS (SELECT 1 FROM seller_orders WHERE order_id = o.id AND status <> 'cancelled') THEN
    RETURN 'cancelled';
  END IF;
  UPDATE orders SET status = 'paid', paid_at = now(), stock_hold_until = NULL WHERE id = o.id;
  RETURN 'confirmed';
END $$;

-- Cancels unpaid orders whose hold has run out; the trigger releases their stock. Safe to repeat.
CREATE OR REPLACE FUNCTION release_expired_gear_holds(p_limit integer DEFAULT 200)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_orders uuid[];
BEGIN
  SELECT array_agg(x.id) INTO v_orders FROM (
    SELECT id FROM orders
     WHERE order_kind = 'merch' AND status = 'pending_payment'
       AND stock_hold_until IS NOT NULL AND stock_hold_until < now()
     ORDER BY stock_hold_until
     LIMIT GREATEST(coalesce(p_limit, 200), 1)
     FOR UPDATE SKIP LOCKED) x;
  IF v_orders IS NULL THEN RETURN 0; END IF;

  -- Same lock order as a seller cancel: seller order first, then variants.
  PERFORM 1 FROM seller_orders WHERE order_id = ANY (v_orders) ORDER BY id FOR UPDATE;
  PERFORM 1 FROM product_variants
    WHERE id IN (SELECT i.variant_id FROM order_items i JOIN seller_orders s ON s.id = i.seller_order_id
                  WHERE s.order_id = ANY (v_orders))
    ORDER BY id FOR UPDATE;

  UPDATE seller_orders
     SET status = 'cancelled', cancelled_at = now(), cancel_reason = 'Payment was not completed in time'
   WHERE order_id = ANY (v_orders) AND status IN ('pending', 'accepted', 'packed');
  UPDATE orders SET status = 'cancelled', cancelled_at = now(), stock_hold_until = NULL
   WHERE id = ANY (v_orders);
  RETURN array_length(v_orders, 1);
END $$;

-- Replaces the 20270109000001 version: the trigger above releases the stock, so this no longer does.
CREATE OR REPLACE FUNCTION cancel_seller_order(p_seller uuid, p_order uuid, p_actor uuid, p_reason text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o seller_orders%ROWTYPE;
  v_unpaid boolean;
BEGIN
  SELECT * INTO o FROM seller_orders WHERE id = p_order AND seller_id = p_seller FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF o.status NOT IN ('pending', 'accepted', 'packed') THEN RETURN 'not_cancellable'; END IF;

  -- Nothing is owed back for an order that was still waiting for its payment.
  v_unpaid := EXISTS (SELECT 1 FROM orders x WHERE x.id = o.order_id
                        AND x.status = 'pending_payment' AND x.stock_hold_until IS NOT NULL);
  UPDATE seller_orders
     SET status = 'cancelled', cancelled_at = now(), cancel_reason = p_reason, cancelled_by = p_actor,
         refund_due_inr = CASE WHEN v_unpaid THEN 0 ELSE o.total_inr END
   WHERE id = o.id;
  RETURN 'cancelled';
END $$;

REVOKE ALL ON FUNCTION refresh_product_stock_status(uuid[])                 FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION move_seller_order_stock(uuid, integer, integer)      FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION settle_seller_order_stock()                          FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION place_gear_order(uuid, text, jsonb, jsonb, integer)  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION confirm_gear_order(uuid)                             FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION release_expired_gear_holds(integer)                  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION cancel_seller_order(uuid, uuid, uuid, text)          FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION place_gear_order(uuid, text, jsonb, jsonb, integer) TO service_role;
GRANT EXECUTE ON FUNCTION confirm_gear_order(uuid)                          TO service_role;
GRANT EXECUTE ON FUNCTION release_expired_gear_holds(integer)               TO service_role;
GRANT EXECUTE ON FUNCTION cancel_seller_order(uuid, uuid, uuid, text)       TO service_role;
