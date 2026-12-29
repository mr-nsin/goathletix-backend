-- Online payments (Razorpay) and add-ons bought at checkout.
-- payments and refunds already exist (20261001000022); this adds the order lines for add-ons and two guards.
-- Additive and safe to run again. NOT APPLIED: the owner runs it in the Supabase SQL editor.

BEGIN;

CREATE TABLE IF NOT EXISTS ticket_addons (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id      uuid NOT NULL REFERENCES orders (id)  ON DELETE CASCADE,
  ticket_id     uuid NOT NULL REFERENCES tickets (id) ON DELETE CASCADE,
  fee_item_id   uuid REFERENCES event_fee_items (id) ON DELETE SET NULL,
  -- Snapshots, so renaming or repricing an add-on never rewrites an order.
  name_snapshot text NOT NULL,
  amount_inr    integer NOT NULL CHECK (amount_inr >= 0),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ticket_addons_order  ON ticket_addons (order_id);
CREATE INDEX IF NOT EXISTS idx_ticket_addons_ticket ON ticket_addons (ticket_id);

-- Server only: row level security on, no policy.
ALTER TABLE ticket_addons ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ticket_addons FROM anon, authenticated;

CREATE UNIQUE INDEX IF NOT EXISTS payments_provider_order_uniq
  ON payments (provider, provider_order_id) WHERE provider_order_id IS NOT NULL;
-- One open checkout per order, so two tabs cannot each be paid.
CREATE UNIQUE INDEX IF NOT EXISTS payments_one_open_per_order
  ON payments (order_id, provider) WHERE status IN ('created', 'failed');

COMMIT;
