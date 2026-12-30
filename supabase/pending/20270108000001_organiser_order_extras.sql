-- Add-ons and paid ticket type upgrades bought after registration. Each purchase is its own order and payment, so the
-- original order's money, refund cap and reports are never rewritten. This table says what that extra order is for.
-- Needs ticket_addons (20261231000001). Additive and safe to run again. NOT APPLIED: run in the Supabase SQL editor.

BEGIN;

CREATE TABLE IF NOT EXISTS order_extras (
  order_id         uuid PRIMARY KEY REFERENCES orders (id) ON DELETE CASCADE,
  event_id         uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  ticket_id        uuid NOT NULL REFERENCES tickets (id) ON DELETE CASCADE,
  kind             text NOT NULL CHECK (kind IN ('addon', 'upgrade')),
  addons           jsonb NOT NULL DEFAULT '[]',
  from_category_id uuid REFERENCES event_categories (id) ON DELETE SET NULL,
  to_category_id   uuid REFERENCES event_categories (id) ON DELETE SET NULL,
  label            text NOT NULL CHECK (char_length(label) <= 400),
  status           text NOT NULL DEFAULT 'awaiting'
                     CHECK (status IN ('awaiting', 'applying', 'applied', 'refunded', 'expired')),
  claimed_at       timestamptz,
  applied_at       timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);
-- One open purchase per entry, so two tabs cannot buy the same thing twice.
CREATE UNIQUE INDEX IF NOT EXISTS order_extras_one_open ON order_extras (ticket_id) WHERE status = 'awaiting';
CREATE INDEX IF NOT EXISTS idx_order_extras_event ON order_extras (event_id);
CREATE INDEX IF NOT EXISTS idx_order_extras_ticket ON order_extras (ticket_id);

-- Server only: row level security on, no policy.
ALTER TABLE order_extras ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON order_extras FROM anon, authenticated;

CREATE UNIQUE INDEX IF NOT EXISTS ticket_addons_once ON ticket_addons (order_id, ticket_id, fee_item_id);

COMMIT;
