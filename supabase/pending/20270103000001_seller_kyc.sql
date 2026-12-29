-- GA-078 seller KYC: PAN in Supabase Vault, payout bank account, and no active store without complete verified KYC.
-- Additive and idempotent. No DROP TABLE, TRUNCATE or DELETE. Apply from the Supabase SQL editor.
-- Same design as the organiser PAN (20261211000041) and bank account (20261211000030), which must already be applied
-- together with 20261001000021 (seller_private) and 20261225000001 (seller_audit_log).
--
--   1. seller_private gains pan_secret_id (Vault secret, never shown) and pan_last4 (for display). The `pan` column stays NULL:
--      a trigger moves every written PAN into Vault. Browser sessions cannot write any of the three.
--   2. seller_bank_accounts: the payout account. The FULL account number is never stored, only the last four digits.
--      RLS on, no policy: only the backend (service role) reads or writes it.
--   3. A store can only BECOME active when its KYC is verified and has a legal name, a PAN and a bank account. This holds for
--      every writer, the service role and any admin portal included.
--
-- Rollback hint (comments only): ALTER TABLE sellers DISABLE TRIGGER require_seller_kyc_for_active_trg;

BEGIN;

DO $$
BEGIN
  IF to_regnamespace('vault') IS NULL OR to_regclass('vault.decrypted_secrets') IS NULL THEN
    RAISE EXCEPTION 'Supabase Vault is not enabled on this project. Enable it (Integrations, Vault) and run this file again.';
  END IF;
  IF to_regclass('public.seller_private') IS NULL OR to_regclass('public.seller_audit_log') IS NULL THEN
    RAISE EXCEPTION 'Run 20261001000021 and 20261225000001 first.';
  END IF;
END $$;

ALTER TABLE seller_private
  ADD COLUMN IF NOT EXISTS pan_secret_id uuid,
  ADD COLUMN IF NOT EXISTS pan_last4     text CHECK (pan_last4 IS NULL OR pan_last4 ~ '^[0-9A-Z]{4}$');

CREATE UNIQUE INDEX IF NOT EXISTS seller_private_pan_secret_key
  ON seller_private (pan_secret_id) WHERE pan_secret_id IS NOT NULL;

COMMENT ON COLUMN seller_private.pan IS 'Never holds a PAN after this file: ab_vault_seller_pan_trg moves it to Vault. Read with get_seller_pan() (service role, audited).';

-- The invoker trigger runs as the caller (a SECURITY DEFINER function would always look like staff).
CREATE OR REPLACE FUNCTION guard_seller_pan_columns()
RETURNS trigger AS $$
BEGIN
  IF NOT is_staff_session() THEN
    IF TG_OP = 'INSERT' THEN
      NEW.pan := NULL;
      NEW.pan_secret_id := NULL;
      NEW.pan_last4 := NULL;
    ELSE
      NEW.pan := OLD.pan;
      NEW.pan_secret_id := OLD.pan_secret_id;
      NEW.pan_last4 := OLD.pan_last4;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

CREATE OR REPLACE TRIGGER aa_guard_seller_pan_columns_trg
  BEFORE INSERT OR UPDATE ON seller_private FOR EACH ROW EXECUTE FUNCTION guard_seller_pan_columns();

CREATE OR REPLACE FUNCTION vault_seller_pan()
RETURNS trigger AS $$
DECLARE
  v_pan  text;
  v_id   uuid;
  v_name text := 'seller_pan:' || NEW.seller_id::text;
BEGIN
  IF NEW.pan IS NULL OR (TG_OP = 'UPDATE' AND NEW.pan IS NOT DISTINCT FROM OLD.pan) THEN
    RETURN NEW;
  END IF;
  v_pan := upper(btrim(NEW.pan));
  IF v_pan !~ '^[A-Z]{5}[0-9]{4}[A-Z]$' THEN
    RAISE EXCEPTION 'invalid PAN format' USING ERRCODE = '22023';
  END IF;

  IF TG_OP = 'UPDATE' THEN v_id := OLD.pan_secret_id; END IF;
  IF v_id IS NULL THEN SELECT s.id INTO v_id FROM vault.secrets s WHERE s.name = v_name; END IF;
  IF v_id IS NULL THEN
    v_id := vault.create_secret(v_pan, v_name, 'Seller PAN (encrypted)');
  ELSE
    PERFORM vault.update_secret(v_id, v_pan);
  END IF;

  NEW.pan_secret_id := v_id;
  NEW.pan_last4 := right(v_pan, 4);
  NEW.pan := NULL;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE TRIGGER ab_vault_seller_pan_trg
  BEFORE INSERT OR UPDATE ON seller_private FOR EACH ROW EXECUTE FUNCTION vault_seller_pan();

CREATE OR REPLACE FUNCTION set_seller_pan(p_seller uuid, p_pan text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Insert first, then update: ON CONFLICT DO UPDATE would see the PAN already blanked by the insert trigger.
  INSERT INTO seller_private (seller_id) VALUES (p_seller) ON CONFLICT (seller_id) DO NOTHING;
  UPDATE seller_private SET pan = p_pan WHERE seller_id = p_seller;
END;
$$;

-- The full PAN, for the admin portal's KYC review. Every call writes an audit row without the PAN.
CREATE OR REPLACE FUNCTION get_seller_pan(p_seller uuid, p_actor uuid, p_reason text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id  uuid;
  v_pan text;
BEGIN
  IF p_reason IS NULL OR p_reason NOT IN ('kyc_review', 'gst_invoice', 'payout', 'support') THEN
    RAISE EXCEPTION 'PAN_READ_REASON_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  SELECT pan_secret_id INTO v_id FROM seller_private WHERE seller_id = p_seller;
  IF v_id IS NOT NULL THEN
    SELECT d.decrypted_secret INTO v_pan FROM vault.decrypted_secrets d WHERE d.id = v_id;
  END IF;
  INSERT INTO seller_audit_log (seller_id, actor_user_id, action, entity_type, entity_id, summary, changes)
  VALUES (p_seller, p_actor, 'kyc.pan_read', 'seller', p_seller::text, 'PAN read',
          jsonb_build_object('reason', p_reason, 'found', v_pan IS NOT NULL));
  RETURN v_pan;
END;
$$;

REVOKE ALL ON FUNCTION set_seller_pan(uuid, text)       FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION get_seller_pan(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION set_seller_pan(uuid, text)       TO service_role;
GRANT EXECUTE ON FUNCTION get_seller_pan(uuid, uuid, text) TO service_role;

-- Browsers lose SELECT on the PAN and the secret id (a table grant cannot be narrowed by revoking one column).
REVOKE SELECT ON seller_private FROM anon, authenticated;
DO $$
DECLARE
  cols text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position) INTO cols
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'seller_private' AND column_name NOT IN ('pan', 'pan_secret_id');
  EXECUTE format('GRANT SELECT (%s) ON public.seller_private TO authenticated', cols);
END $$;

CREATE TABLE IF NOT EXISTS seller_bank_accounts (
  seller_id           uuid PRIMARY KEY REFERENCES sellers (id) ON DELETE CASCADE,
  account_holder      text NOT NULL CHECK (char_length(account_holder) BETWEEN 2 AND 120),
  bank_name           text NOT NULL CHECK (char_length(bank_name) BETWEEN 2 AND 120),
  ifsc                text NOT NULL CHECK (ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  account_last4       text NOT NULL CHECK (account_last4 ~ '^[0-9]{4}$'),
  upi_id              text CHECK (upi_id IS NULL OR char_length(upi_id) <= 60),
  verification_status text NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'verified', 'failed')),
  verified_at         timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE TRIGGER update_seller_bank_accounts_modtime
  BEFORE UPDATE ON seller_bank_accounts FOR EACH ROW EXECUTE FUNCTION update_modified_column();

ALTER TABLE seller_bank_accounts ENABLE ROW LEVEL SECURITY;
-- No policies on purpose: no browser role can read or write bank details.

-- A store becomes active only with complete, verified KYC, whoever writes.
CREATE OR REPLACE FUNCTION require_seller_kyc_for_active()
RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'active' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'active') AND NOT EXISTS (
    SELECT 1 FROM seller_private p
    WHERE p.seller_id = NEW.id
      AND p.kyc_status = 'verified'
      AND coalesce(btrim(p.legal_name), '') <> ''
      AND p.pan_secret_id IS NOT NULL
      AND EXISTS (SELECT 1 FROM seller_bank_accounts b WHERE b.seller_id = p.seller_id)
  ) THEN
    RAISE EXCEPTION 'SELLER_KYC_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE TRIGGER require_seller_kyc_for_active_trg
  BEFORE INSERT OR UPDATE OF status ON sellers
  FOR EACH ROW EXECUTE FUNCTION require_seller_kyc_for_active();

COMMIT;
