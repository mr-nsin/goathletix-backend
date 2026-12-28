-- GA-077 item 8: per-event group and member discounts. Run by hand in the Supabase SQL editor.
-- Idempotent and additive. RLS on with no public policy: only the backend (service role) reads it,
-- because it holds member email lists and codes. Until applied, checkout works with no automatic discount.
BEGIN;

CREATE TABLE IF NOT EXISTS event_discount_rules (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id           uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  kind               text NOT NULL CHECK (kind IN ('group', 'member')),
  name               text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 60),
  min_seats          integer NOT NULL DEFAULT 1 CHECK (min_seats BETWEEN 1 AND 20),
  discount_type      text NOT NULL CHECK (discount_type IN ('percent', 'flat')),
  discount_value     integer NOT NULL CHECK (discount_value >= 1),
  member_code        text CHECK (member_code IS NULL OR char_length(member_code) BETWEEN 3 AND 40),
  member_emails      text[] NOT NULL DEFAULT '{}',
  stacks_with_coupon boolean NOT NULL DEFAULT false,
  is_active          boolean NOT NULL DEFAULT true,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (discount_type <> 'percent' OR discount_value <= 100)
);
CREATE INDEX IF NOT EXISTS idx_event_discount_rules_event ON event_discount_rules (event_id);
ALTER TABLE event_discount_rules ENABLE ROW LEVEL SECURITY;

COMMIT;
