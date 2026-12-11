-- 0032: event coupons (GA-071 Phase 2).
--
-- The `coupons` table already exists (0021 seller coupons, 0022 added organizer_id / event_id / unlocks_category_id). The demo's coupon
-- model (code, percent or flat, max uses, per buyer, valid window, one event or all events, specific tickets, on/off, used count) fits it
-- except for these gaps, which this file closes:
--   * per_user_limit is NOT NULL > 0, but the demo allows "unlimited per buyer"        -> made nullable (NULL = unlimited)
--   * no "applies to these ticket types" list                                         -> coupon_categories join table
--   * no description, auto-apply flag or creator                                      -> three columns
--   * coupon_redemptions.user_id is NOT NULL, but guests can book (0027)              -> nullable, plus buyer_email for per-buyer limits
--   * nothing stops an organiser pointing a coupon at somebody else's event           -> guard trigger
--   * redeeming is a read-then-write race (two buyers take the last use)              -> redeem_coupon() locks the coupon row
--
-- Code uniqueness is NOT changed here: 0040 replaces the platform-wide index coupons_code_key with per-organiser uniqueness (owner
-- decision Q3) and adds resolve_coupon(event, code). Until 0040 runs, codes stay unique platform-wide.
--
-- Additive and idempotent. No DROP, TRUNCATE or DELETE statements.
-- Rollback hint (comments only):
--   -- DROP FUNCTION redeem_coupon(uuid, uuid, uuid, text, integer); DROP TABLE coupon_categories;
--   -- ALTER TABLE coupons DROP COLUMN description, DROP COLUMN auto_apply, DROP COLUMN created_by;
--   -- ALTER TABLE coupon_redemptions DROP COLUMN buyer_email, DROP COLUMN event_id;
--
-- Requires 0021, 0022, 0027, 0031 (is_event_organizer_admin). NOT APPLIED from the repository.

BEGIN;

CREATE OR REPLACE FUNCTION pg_temp.ga_policy(p_table text, p_name text, p_cmd text, p_using text, p_check text)
RETURNS void LANGUAGE plpgsql AS $fn$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = p_table AND policyname = p_name) THEN
    EXECUTE format('CREATE POLICY %I ON public.%I FOR %s%s%s', p_name, p_table, p_cmd,
                   CASE WHEN p_using IS NOT NULL THEN ' USING (' || p_using || ')' ELSE '' END,
                   CASE WHEN p_check IS NOT NULL THEN ' WITH CHECK (' || p_check || ')' ELSE '' END);
  END IF;
END;
$fn$;

-- ---------------------------------------------------------------------------
-- 1. coupons: the missing columns
-- ---------------------------------------------------------------------------
ALTER TABLE coupons ALTER COLUMN per_user_limit DROP NOT NULL;      -- NULL = unlimited per buyer; the existing CHECK (> 0) still holds for values
ALTER TABLE coupons
  ADD COLUMN IF NOT EXISTS description text CHECK (char_length(description) <= 200),
  ADD COLUMN IF NOT EXISTS auto_apply  boolean NOT NULL DEFAULT false,   -- applied at checkout without typing the code
  ADD COLUMN IF NOT EXISTS created_by  uuid REFERENCES profiles (id) ON DELETE SET NULL;

-- An event coupon needs an organiser owner.
DO $$ BEGIN
  ALTER TABLE coupons ADD CONSTRAINT coupons_event_needs_organizer CHECK (event_id IS NULL OR organizer_id IS NOT NULL);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS idx_coupons_organizer_event ON coupons (organizer_id, event_id) WHERE organizer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_coupons_event           ON coupons (event_id) WHERE event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_coupons_unlocks         ON coupons (unlocks_category_id) WHERE unlocks_category_id IS NOT NULL;

-- The event and the unlocked ticket type must belong to the coupon's organiser, whoever writes the row.
CREATE OR REPLACE FUNCTION guard_coupon_scope()
RETURNS trigger AS $$
BEGIN
  IF NEW.event_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM events e WHERE e.id = NEW.event_id AND e.organizer_id = NEW.organizer_id) THEN
    RAISE EXCEPTION 'coupon event does not belong to the coupon organiser' USING ERRCODE = '23514';
  END IF;
  IF NEW.unlocks_category_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM event_categories c JOIN events e ON e.id = c.event_id
       WHERE c.id = NEW.unlocks_category_id AND e.organizer_id = NEW.organizer_id
         AND (NEW.event_id IS NULL OR c.event_id = NEW.event_id)) THEN
    RAISE EXCEPTION 'unlocked ticket type does not belong to the coupon event' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

CREATE OR REPLACE TRIGGER guard_coupon_scope_trg
  BEFORE INSERT OR UPDATE OF organizer_id, event_id, unlocks_category_id ON coupons
  FOR EACH ROW EXECUTE FUNCTION guard_coupon_scope();

-- ---------------------------------------------------------------------------
-- 2. coupon_categories: restrict a coupon to some ticket types (no rows = every ticket type)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS coupon_categories (
  coupon_id   uuid NOT NULL REFERENCES coupons (id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES event_categories (id) ON DELETE CASCADE,
  PRIMARY KEY (coupon_id, category_id)
);
CREATE INDEX IF NOT EXISTS idx_coupon_categories_category ON coupon_categories (category_id);

ALTER TABLE coupon_categories ENABLE ROW LEVEL SECURITY;
-- Codes are never publicly listable, and neither is what they apply to: organiser admins only.
SELECT pg_temp.ga_policy('coupon_categories', 'Organiser admins manage coupon ticket types', 'ALL',
  'EXISTS (SELECT 1 FROM coupons c WHERE c.id = coupon_categories.coupon_id AND c.organizer_id IS NOT NULL AND is_organizer_admin(c.organizer_id, auth.uid()))',
  'EXISTS (SELECT 1 FROM coupons c WHERE c.id = coupon_categories.coupon_id AND c.organizer_id IS NOT NULL AND is_organizer_admin(c.organizer_id, auth.uid()))');

-- ---------------------------------------------------------------------------
-- 3. coupon_redemptions: guests and per-buyer counting
-- ---------------------------------------------------------------------------
ALTER TABLE coupon_redemptions ALTER COLUMN user_id DROP NOT NULL;   -- a guest order has no profile
ALTER TABLE coupon_redemptions
  ADD COLUMN IF NOT EXISTS buyer_email text,                          -- lower-cased; the per-buyer limit counts by user_id or this
  ADD COLUMN IF NOT EXISTS event_id    uuid REFERENCES events (id) ON DELETE SET NULL;

DO $$ BEGIN
  ALTER TABLE coupon_redemptions ADD CONSTRAINT coupon_redemptions_has_buyer CHECK (user_id IS NOT NULL OR buyer_email IS NOT NULL);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS idx_coupon_redemptions_buyer_email ON coupon_redemptions (coupon_id, buyer_email) WHERE buyer_email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_coupon_redemptions_user        ON coupon_redemptions (coupon_id, user_id)     WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_coupon_redemptions_order       ON coupon_redemptions (order_id);
CREATE INDEX IF NOT EXISTS idx_coupon_redemptions_event       ON coupon_redemptions (event_id) WHERE event_id IS NOT NULL;

ALTER TABLE coupon_redemptions ENABLE ROW LEVEL SECURITY;
-- Organisers see who used their codes (buyer_email is personal data: organiser admins of the coupon's organiser only).
SELECT pg_temp.ga_policy('coupon_redemptions', 'Organiser admins read redemptions of their coupons', 'SELECT',
  'EXISTS (SELECT 1 FROM coupons c WHERE c.id = coupon_redemptions.coupon_id AND c.organizer_id IS NOT NULL AND is_organizer_admin(c.organizer_id, auth.uid()))', NULL);

-- ---------------------------------------------------------------------------
-- 4. redeem_coupon: validate and count one use atomically (the backend computes the discount amount; this enforces the limits)
-- ---------------------------------------------------------------------------
-- Failures raise with a stable prefix the backend maps to an HTTP error:
--   COUPON_INVALID, COUPON_DISABLED, COUPON_NOT_STARTED, COUPON_EXPIRED, COUPON_USED_UP, COUPON_PER_USER_LIMIT, COUPON_WRONG_EVENT
-- Calling it twice for the same (coupon, order) is harmless: the second call counts nothing.
CREATE OR REPLACE FUNCTION redeem_coupon(p_coupon uuid, p_order uuid, p_user uuid, p_email text, p_amount integer)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  c        coupons%ROWTYPE;
  v_email  text := lower(nullif(btrim(p_email), ''));
  v_mine   integer;
  v_event  uuid;
  v_used   integer;
BEGIN
  IF p_user IS NULL AND v_email IS NULL THEN
    RAISE EXCEPTION 'COUPON_INVALID' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO c FROM coupons WHERE id = p_coupon FOR UPDATE;     -- serialises concurrent redemptions of the same code
  IF NOT FOUND THEN RAISE EXCEPTION 'COUPON_INVALID' USING ERRCODE = 'P0001'; END IF;
  IF NOT c.is_active THEN RAISE EXCEPTION 'COUPON_DISABLED' USING ERRCODE = 'P0001'; END IF;
  IF c.starts_at IS NOT NULL AND now() < c.starts_at THEN RAISE EXCEPTION 'COUPON_NOT_STARTED' USING ERRCODE = 'P0001'; END IF;
  IF c.ends_at   IS NOT NULL AND now() > c.ends_at   THEN RAISE EXCEPTION 'COUPON_EXPIRED'     USING ERRCODE = 'P0001'; END IF;
  IF c.usage_limit IS NOT NULL AND c.used_count >= c.usage_limit THEN RAISE EXCEPTION 'COUPON_USED_UP' USING ERRCODE = 'P0001'; END IF;

  SELECT o.event_context_id INTO v_event FROM orders o WHERE o.id = p_order;
  IF c.event_id IS NOT NULL AND v_event IS DISTINCT FROM c.event_id THEN
    RAISE EXCEPTION 'COUPON_WRONG_EVENT' USING ERRCODE = 'P0001';
  END IF;
  -- An organiser's code only works on that organiser's events (codes are unique per organiser, so the same text can exist elsewhere).
  IF c.organizer_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM events ev WHERE ev.id = v_event AND ev.organizer_id = c.organizer_id) THEN
    RAISE EXCEPTION 'COUPON_WRONG_EVENT' USING ERRCODE = 'P0001';
  END IF;

  IF c.per_user_limit IS NOT NULL THEN
    SELECT count(*) INTO v_mine FROM coupon_redemptions r
    WHERE r.coupon_id = c.id
      AND ((p_user IS NOT NULL AND r.user_id = p_user) OR (v_email IS NOT NULL AND r.buyer_email = v_email))
      AND r.order_id <> p_order;
    IF v_mine >= c.per_user_limit THEN RAISE EXCEPTION 'COUPON_PER_USER_LIMIT' USING ERRCODE = 'P0001'; END IF;
  END IF;

  INSERT INTO coupon_redemptions (coupon_id, order_id, user_id, buyer_email, event_id, amount_inr)
  VALUES (c.id, p_order, p_user, v_email, v_event, greatest(coalesce(p_amount, 0), 0))
  ON CONFLICT (coupon_id, order_id) DO NOTHING;
  IF FOUND THEN
    UPDATE coupons SET used_count = used_count + 1 WHERE id = c.id RETURNING used_count INTO v_used;
  ELSE
    v_used := c.used_count;
  END IF;

  RETURN jsonb_build_object('coupon_id', c.id, 'code', c.code, 'used_count', v_used, 'usage_limit', c.usage_limit);
END;
$$;

REVOKE ALL ON FUNCTION redeem_coupon(uuid, uuid, uuid, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION redeem_coupon(uuid, uuid, uuid, text, integer) TO service_role;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261211000032', 'event_coupons') ON CONFLICT DO NOTHING;

COMMIT;
