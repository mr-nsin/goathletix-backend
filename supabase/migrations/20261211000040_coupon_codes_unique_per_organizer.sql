-- 0040: coupon codes are unique PER ORGANISER, not across the whole platform (owner decision Q3, 2026-12-11).
--
-- *** THIS FILE REPLACES ONE EXISTING INDEX: coupons_code_key (0021, UNIQUE on upper(code), platform-wide). ***
-- The owner explicitly authorised that single `DROP INDEX IF EXISTS` for this one index only. It is the only executable DROP in the
-- whole GA-071 migration set. The new indexes are created FIRST, in the same transaction, so there is never a moment without a
-- uniqueness rule, and if a new index cannot be built the transaction rolls back and the old index stays.
--
-- New rule (case-insensitive, `upper(code)`):
--   organiser coupons   unique per organizer_id         two organisers may both have WELCOME10
--   seller coupons      unique per seller_id            same rule for marketplace sellers (0021 owner column)
--   platform coupons    unique among themselves         organizer_id IS NULL AND seller_id IS NULL
--
-- Pre-check, read-only, run BEFORE applying. Every result must be zero rows. The old index was stricter (one code, one coupon, whole
-- platform), so existing data cannot violate the new rules; this query proves it and confirms the old index name on the live database:
--   select upper(code), coalesce(organizer_id, seller_id) as owner, count(*) from coupons
--   group by 1, 2 having count(*) > 1;
--   select indexname, indexdef from pg_indexes where schemaname = 'public' and tablename = 'coupons' and indexname = 'coupons_code_key';
--     -- expect exactly one row, definition ending in (upper(code))
--
-- CHECKOUT CONSEQUENCE (the backend must change with this migration): a code can now match several coupons, so a lookup by code alone is
-- wrong. Resolve it for the event being bought with resolve_coupon(event_id, code) below, or in code with the same precedence:
--   1. the coupon of the event's organiser, restricted to that event;  2. the organiser-wide coupon;  3. a platform-wide coupon.
-- redeem_coupon() (0032) also re-checks that the coupon's organiser owns the event, so a code cannot be redeemed across organisers.
--
-- Rollback hint (comments only; works only while no two scopes share a code):
--   -- CREATE UNIQUE INDEX coupons_code_key ON coupons (upper(code));
--
-- Requires 0021, 0022, 0032. NOT APPLIED from the repository.

BEGIN;

-- 1. New rules first.
CREATE UNIQUE INDEX IF NOT EXISTS coupons_code_per_organizer
  ON coupons (organizer_id, upper(code)) WHERE organizer_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS coupons_code_per_seller
  ON coupons (seller_id, upper(code)) WHERE seller_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS coupons_code_platform
  ON coupons (upper(code)) WHERE organizer_id IS NULL AND seller_id IS NULL;

-- 2. Then the one authorised replacement.
DROP INDEX IF EXISTS coupons_code_key;

-- 3. Lookup used by checkout: the coupon id a buyer's code means for THIS event, or NULL.
CREATE OR REPLACE FUNCTION resolve_coupon(p_event uuid, p_code text)
RETURNS uuid
LANGUAGE sql STABLE
SET search_path = public, pg_temp
AS $$
  SELECT c.id
  FROM coupons c
  JOIN events e ON e.id = p_event
  WHERE upper(c.code) = upper(btrim(p_code))
    AND c.seller_id IS NULL
    AND ((c.organizer_id = e.organizer_id AND (c.event_id IS NULL OR c.event_id = p_event))
         OR (c.organizer_id IS NULL AND c.event_id IS NULL))
  ORDER BY (c.event_id IS NOT NULL) DESC,       -- event-specific beats organiser-wide
           (c.organizer_id IS NOT NULL) DESC    -- organiser beats platform-wide
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION resolve_coupon(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION resolve_coupon(uuid, text) TO service_role;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261211000040', 'coupon_codes_unique_per_organizer') ON CONFLICT DO NOTHING;

COMMIT;
