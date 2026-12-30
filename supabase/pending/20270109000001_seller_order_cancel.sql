-- GA-078: a seller cancels an order that has not shipped. Held stock is released and the refund is recorded
-- as DUE (nothing is sent: no payment provider is connected). Additive and idempotent.
--
-- Contract for the future checkout: placing an order holds stock (product_variants.reserved_qty + quantity);
-- cancelling releases it here; shipping must consume it (not built yet).

ALTER TABLE seller_orders ADD COLUMN IF NOT EXISTS cancel_reason text;
ALTER TABLE seller_orders ADD COLUMN IF NOT EXISTS cancelled_by uuid;
ALTER TABLE seller_orders ADD COLUMN IF NOT EXISTS refund_due_inr integer CHECK (refund_due_inr >= 0);

-- One transaction: the order row is locked, so two cancels cannot release the same stock twice.
CREATE OR REPLACE FUNCTION cancel_seller_order(p_seller uuid, p_order uuid, p_actor uuid, p_reason text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o seller_orders%ROWTYPE;
BEGIN
  SELECT * INTO o FROM seller_orders WHERE id = p_order AND seller_id = p_seller FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF o.status NOT IN ('pending', 'accepted', 'packed') THEN RETURN 'not_cancellable'; END IF;

  UPDATE product_variants v
     SET reserved_qty = GREATEST(0, v.reserved_qty - i.qty)
    FROM (SELECT variant_id, sum(quantity)::int AS qty
            FROM order_items
           WHERE seller_order_id = o.id AND variant_id IS NOT NULL
           GROUP BY variant_id) i
   WHERE v.id = i.variant_id;

  UPDATE seller_orders
     SET status = 'cancelled', cancelled_at = now(), cancel_reason = p_reason,
         cancelled_by = p_actor, refund_due_inr = o.total_inr
   WHERE id = o.id;
  RETURN 'cancelled';
END $$;

REVOKE ALL ON FUNCTION cancel_seller_order(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION cancel_seller_order(uuid, uuid, uuid, text) TO service_role;
