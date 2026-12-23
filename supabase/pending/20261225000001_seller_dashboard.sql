-- GA-075 seller dashboard, phase 1. Additive and idempotent. Apply from the Supabase SQL editor.
--   1. sellers.banner_url: the storefront banner (https URL, set by the seller).
--   2. seller_audit_log: who changed what in a store. Append only. RLS on, no policy: only the
--      backend (service role) reads or writes it.
-- The API tolerates both being absent: the banner is not saved and audit rows are skipped, with a log line.

ALTER TABLE IF EXISTS sellers
  ADD COLUMN IF NOT EXISTS banner_url text
    CHECK (banner_url IS NULL OR (banner_url ~ '^https://' AND char_length(banner_url) <= 500));

CREATE TABLE IF NOT EXISTS seller_audit_log (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  seller_id     uuid NOT NULL REFERENCES sellers (id) ON DELETE CASCADE,
  actor_user_id uuid,
  action        text NOT NULL CHECK (action ~ '^[a-z_]+\.[a-z_]+$'),
  entity_type   text NOT NULL,
  entity_id     text,
  summary       text,
  changes       jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_seller_audit_seller_created ON seller_audit_log (seller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_seller_audit_entity ON seller_audit_log (entity_type, entity_id) WHERE entity_id IS NOT NULL;

CREATE OR REPLACE FUNCTION protect_seller_audit_log()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'seller_audit_log is append only';
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS protect_seller_audit_log_trg ON seller_audit_log;
CREATE TRIGGER protect_seller_audit_log_trg
  BEFORE UPDATE ON seller_audit_log FOR EACH ROW EXECUTE FUNCTION protect_seller_audit_log();

ALTER TABLE seller_audit_log ENABLE ROW LEVEL SECURITY;
-- No policies on purpose: no browser role can read or write the log.
