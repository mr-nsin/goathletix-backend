-- 0041: encrypt the organiser PAN in Supabase Vault, and make payouts require FULL KYC (owner decisions Q7, 2026-12-11).
--
-- PART A, PAN encryption
--   Today organizer_private.pan (0022) is plaintext. Design: the PAN lives in Supabase Vault (authenticated encryption, key managed by
--   Supabase and not present in database dumps). organizer_private keeps only
--     pan_secret_id   the Vault secret id (uuid), never shown to browsers
--     pan_last4       for display (0030, now a stored column)
--   and the backend reads the full PAN through get_organizer_pan(), which is service_role only and writes an audit row every time.
--   PAN is low volume and read only for KYC review, GST invoices and payouts, which is why Vault fits. Fallback if Vault proves
--   unavailable: AES-256-GCM in NestJS with a key held in env and the same two-column layout (store the ciphertext in a text column).
--
--   THIS FILE DOES NOT CLEAR THE PLAINTEXT. It backfills existing PANs into Vault and leaves `pan` untouched. After this file runs,
--   NEW and UPDATED PANs are moved into Vault by a trigger and `pan` is stored as NULL for them. Clearing the OLD plaintext is the
--   separate FINAL file 20261211000042, to be run only after you have verified decryption (see the checks below).
--
-- PART B, payouts need full KYC
--   Lite check (0029, lite_verified_at) only unlocks PUBLISHING PAID EVENTS. A payout needs full KYC: organizer_private.kyc_status =
--   'verified' with kyc_verified_at and a named reviewer (kyc_reviewed_by, new, staff-only), a legal name, a PAN on file, and a verified
--   primary bank account (0030). organizer_can_receive_payouts(organizer) answers that; the payout endpoint must call it, and a trigger on
--   organizer_payouts refuses scheduled, processing or paid rows for an organiser that fails it (on_hold and failed rows are allowed).
--
-- VERIFICATION STATUS OF THE VAULT API: written from knowledge of the Supabase Vault extension (schema `vault`; functions
-- vault.create_secret(secret, name, description) and vault.update_secret(id, secret); view vault.decrypted_secrets with a
-- decrypted_secret column). It could NOT be checked against current Supabase documentation from the authoring environment (no web
-- access), and it was not executed. Run the read-only pre-checks below first. If any fails, stop and tell the engineer.
--
-- Pre-checks, read-only, run BEFORE applying (all must succeed):
--   select extname, extversion from pg_extension where extname in ('supabase_vault', 'pgsodium');              -- supabase_vault present
--   select proname, pg_get_function_identity_arguments(oid) from pg_proc
--     where pronamespace = 'vault'::regnamespace and proname in ('create_secret', 'update_secret');              -- both listed
--   select column_name from information_schema.columns where table_schema = 'vault' and table_name = 'decrypted_secrets';  -- decrypted_secret
--   select count(*) as plaintext_pans from organizer_private where pan is not null;                              -- how many will be backfilled
--   select to_regclass('public.organizer_audit_log');                                                            -- 0039 applied, not null
--
-- If Vault is not enabled: Supabase dashboard, Integrations, Vault, Enable. This file stops with a clear error when the schema is missing.
--
-- Column privileges (end of file): browsers (anon, authenticated) lose SELECT on organizer_private.pan and .pan_secret_id. A table-level
-- SELECT grant cannot be narrowed by revoking one column, so the file revokes the table-level SELECT and grants SELECT on every other
-- column. Consequence: a client query that selects `*` from organizer_private is refused; clients must name columns. Columns added to
-- the table later need their own GRANT SELECT (column) to authenticated. The backend uses the service role and is unaffected.
--
-- Additive and idempotent. No DROP, TRUNCATE or DELETE statements. The backfill is a qualified UPDATE.
-- Rollback hint (comments only): the plaintext is untouched by this file, so rollback is
--   -- ALTER TABLE organizer_private DISABLE TRIGGER ab_vault_organizer_pan_trg;   (and aa_guard_organizer_pan_columns_trg)
--   -- GRANT SELECT ON organizer_private TO authenticated;
--   -- (secrets already created in Vault can stay; they are only referenced by pan_secret_id)
--
-- Requires 0022, 0029 (optional), 0030, 0039, and Supabase Vault. NOT APPLIED from the repository.

BEGIN;

DO $$
BEGIN
  IF to_regnamespace('vault') IS NULL OR to_regclass('vault.decrypted_secrets') IS NULL THEN
    RAISE EXCEPTION 'Supabase Vault is not enabled on this project (schema vault / view vault.decrypted_secrets missing). Enable it in the dashboard (Integrations, Vault) and run this file again.';
  END IF;
  IF to_regclass('public.organizer_audit_log') IS NULL THEN
    RAISE EXCEPTION 'Run 0039 (organizer_audit_log) first: get_organizer_pan writes an audit row.';
  END IF;
  IF to_regclass('public.organizer_bank_accounts') IS NULL THEN
    RAISE EXCEPTION 'Run 0030 (organizer_bank_accounts) first: the payout gate needs it.';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- A1. Columns
-- ---------------------------------------------------------------------------
ALTER TABLE organizer_private
  ADD COLUMN IF NOT EXISTS pan_secret_id   uuid,
  ADD COLUMN IF NOT EXISTS kyc_reviewed_by uuid REFERENCES profiles (id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS organizer_private_pan_secret_key
  ON organizer_private (pan_secret_id) WHERE pan_secret_id IS NOT NULL;

COMMENT ON COLUMN organizer_private.pan IS 'LEGACY plaintext PAN. New and updated PANs are moved into Vault by ab_vault_organizer_pan_trg and stored here as NULL. Read the PAN with get_organizer_pan() (service role, audited); show pan_last4 in UIs. Cleared for existing rows by migration 0042.';
COMMENT ON COLUMN organizer_private.pan_secret_id IS 'Supabase Vault secret id holding the encrypted PAN. Not selectable by browsers.';
COMMENT ON COLUMN organizer_private.kyc_reviewed_by IS 'Staff profile who approved full KYC. Set by staff or the backend only (guard_organizer_kyc_reviewer_trg).';

-- ---------------------------------------------------------------------------
-- A2. Triggers: every CHANGE of a PAN goes into Vault, whoever wrote it (including create_organizer_application, 0028 and 0029)
-- ---------------------------------------------------------------------------
-- Two triggers, because is_staff_session() must run as the CALLER (a SECURITY DEFINER function would always look like staff):
--   aa_guard_organizer_pan_columns_trg  (invoker)  a browser session cannot point pan_secret_id at somebody else's secret or fake pan_last4
--   ab_vault_organizer_pan_trg          (definer)  encrypts a new or changed PAN into Vault, stores the secret id and last four, nulls `pan`
-- An UPDATE that leaves `pan` unchanged (including the backfill below and any unrelated KYC update) does not touch it, so legacy plaintext
-- stays exactly as it was until the FINAL file clears it.
CREATE OR REPLACE FUNCTION guard_organizer_pan_columns()
RETURNS trigger AS $$
BEGIN
  IF NOT is_staff_session() THEN
    IF TG_OP = 'INSERT' THEN
      NEW.pan_secret_id := NULL;
      NEW.pan_last4 := NULL;
    ELSE
      NEW.pan_secret_id := OLD.pan_secret_id;
      NEW.pan_last4 := OLD.pan_last4;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

CREATE OR REPLACE TRIGGER aa_guard_organizer_pan_columns_trg
  BEFORE INSERT OR UPDATE ON organizer_private FOR EACH ROW EXECUTE FUNCTION guard_organizer_pan_columns();

CREATE OR REPLACE FUNCTION vault_organizer_pan()
RETURNS trigger AS $$
DECLARE
  v_pan  text;
  v_id   uuid;
  v_name text := 'organizer_pan:' || NEW.organizer_id::text;
BEGIN
  IF NEW.pan IS NULL OR (TG_OP = 'UPDATE' AND NEW.pan IS NOT DISTINCT FROM OLD.pan) THEN
    RETURN NEW;
  END IF;

  v_pan := upper(btrim(NEW.pan));
  IF v_pan !~ '^[A-Z]{5}[0-9]{4}[A-Z]$' THEN
    RAISE EXCEPTION 'invalid PAN format' USING ERRCODE = '22023';
  END IF;

  IF TG_OP = 'UPDATE' THEN v_id := OLD.pan_secret_id; END IF;
  IF v_id IS NULL THEN SELECT s.id INTO v_id FROM vault.secrets s WHERE s.name = v_name; END IF;   -- a retry after a failed attempt
  IF v_id IS NULL THEN
    v_id := vault.create_secret(v_pan, v_name, 'Organiser PAN (encrypted)');
  ELSE
    PERFORM vault.update_secret(v_id, v_pan);
  END IF;

  NEW.pan_secret_id := v_id;
  NEW.pan_last4 := right(v_pan, 4);
  NEW.pan := NULL;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE TRIGGER ab_vault_organizer_pan_trg
  BEFORE INSERT OR UPDATE ON organizer_private FOR EACH ROW EXECUTE FUNCTION vault_organizer_pan();

-- ---------------------------------------------------------------------------
-- A3. set_organizer_pan / get_organizer_pan / has_organizer_pan (service role only)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION set_organizer_pan(p_organizer uuid, p_pan text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE organizer_private SET pan = p_pan WHERE organizer_id = p_organizer;   -- ab_vault_organizer_pan_trg encrypts it and nulls the column
  IF NOT FOUND THEN RAISE EXCEPTION 'ORGANIZER_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
END;
$$;

-- Returns the full PAN. Every call writes an audit row (never containing the PAN). p_reason is mandatory and from a fixed list.
-- During the transition, a row with no Vault secret yet falls back to its legacy plaintext, and the audit row says so.
CREATE OR REPLACE FUNCTION get_organizer_pan(p_organizer uuid, p_actor uuid, p_reason text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id     uuid;
  v_legacy text;
  v_pan    text;
  v_source text;
BEGIN
  IF p_reason IS NULL OR p_reason NOT IN ('kyc_review', 'gst_invoice', 'payout', 'support') THEN
    RAISE EXCEPTION 'PAN_READ_REASON_REQUIRED' USING ERRCODE = 'P0001';
  END IF;

  SELECT pan_secret_id, pan INTO v_id, v_legacy FROM organizer_private WHERE organizer_id = p_organizer;
  IF NOT FOUND THEN RAISE EXCEPTION 'ORGANIZER_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;

  IF v_id IS NOT NULL THEN
    SELECT d.decrypted_secret INTO v_pan FROM vault.decrypted_secrets d WHERE d.id = v_id;
    v_source := 'vault';
  ELSE
    v_pan := v_legacy;
    v_source := CASE WHEN v_legacy IS NULL THEN 'none' ELSE 'legacy_plaintext' END;
  END IF;

  INSERT INTO organizer_audit_log (organizer_id, actor_user_id, actor_kind, action, entity_type, entity_id, summary, changes)
  VALUES (p_organizer, p_actor, CASE WHEN p_actor IS NULL THEN 'system' ELSE 'user' END, 'kyc.pan_read', 'organizer_private', p_organizer,
          'PAN read', jsonb_build_object('reason', p_reason, 'source', v_source, 'found', v_pan IS NOT NULL));

  RETURN v_pan;
END;
$$;

CREATE OR REPLACE FUNCTION has_organizer_pan(p_organizer uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM organizer_private p WHERE p.organizer_id = p_organizer AND (p.pan_secret_id IS NOT NULL OR p.pan IS NOT NULL));
$$;

REVOKE ALL ON FUNCTION set_organizer_pan(uuid, text)            FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION get_organizer_pan(uuid, uuid, text)      FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION has_organizer_pan(uuid)                  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION set_organizer_pan(uuid, text)         TO service_role;
GRANT EXECUTE ON FUNCTION get_organizer_pan(uuid, uuid, text)   TO service_role;
GRANT EXECUTE ON FUNCTION has_organizer_pan(uuid)               TO service_role;

-- ---------------------------------------------------------------------------
-- A4. Backfill: encrypt every existing plaintext PAN. The plaintext column is left as it is (0042 clears it later).
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT organizer_id, pan FROM organizer_private WHERE pan IS NOT NULL AND pan_secret_id IS NULL LOOP
    UPDATE organizer_private
       SET pan_secret_id = vault.create_secret(upper(btrim(r.pan)), 'organizer_pan:' || r.organizer_id::text, 'Organiser PAN (encrypted)'),
           pan_last4 = right(upper(btrim(r.pan)), 4)
     WHERE organizer_id = r.organizer_id;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- A5. Column privileges: browsers cannot read the PAN or the secret id
-- ---------------------------------------------------------------------------
REVOKE SELECT ON organizer_private FROM anon, authenticated;

DO $$
DECLARE
  cols text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position) INTO cols
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'organizer_private' AND column_name NOT IN ('pan', 'pan_secret_id');
  EXECUTE format('GRANT SELECT (%s) ON public.organizer_private TO authenticated', cols);
END $$;

-- ---------------------------------------------------------------------------
-- B1. Full KYC and the payout gate
-- ---------------------------------------------------------------------------
-- Only staff or the backend name the reviewer.
CREATE OR REPLACE FUNCTION guard_organizer_kyc_reviewer()
RETURNS trigger AS $$
BEGIN
  IF NOT is_staff_session() THEN
    IF TG_OP = 'INSERT' THEN
      NEW.kyc_reviewed_by := NULL;
    ELSE
      NEW.kyc_reviewed_by := OLD.kyc_reviewed_by;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

CREATE OR REPLACE TRIGGER guard_organizer_kyc_reviewer_trg
  BEFORE INSERT OR UPDATE ON organizer_private FOR EACH ROW EXECUTE FUNCTION guard_organizer_kyc_reviewer();

-- The question the payout endpoint must ask. Full KYC means: approved by staff (status verified, timestamp, named reviewer), a legal name,
-- a PAN on file, and a verified primary bank account. The lite check (0029) is deliberately NOT enough.
CREATE OR REPLACE FUNCTION organizer_can_receive_payouts(p_organizer uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM organizer_private p
    WHERE p.organizer_id = p_organizer
      AND p.kyc_status = 'verified'
      AND p.kyc_verified_at IS NOT NULL
      AND p.kyc_reviewed_by IS NOT NULL
      AND coalesce(btrim(p.legal_name), '') <> ''
      AND (p.pan_secret_id IS NOT NULL OR p.pan IS NOT NULL)
      AND EXISTS (SELECT 1 FROM organizer_bank_accounts b
                  WHERE b.organizer_id = p.organizer_id AND b.is_primary AND b.verification_status = 'verified'));
$$;

REVOKE ALL ON FUNCTION organizer_can_receive_payouts(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION organizer_can_receive_payouts(uuid) TO service_role;

-- Schema-level enforcement, whoever writes (service role included): no live payout without full KYC.
CREATE OR REPLACE FUNCTION require_full_kyc_for_payout()
RETURNS trigger AS $$
BEGIN
  IF NEW.status IN ('scheduled', 'processing', 'paid') AND NOT organizer_can_receive_payouts(NEW.organizer_id) THEN
    RAISE EXCEPTION 'PAYOUT_REQUIRES_FULL_KYC' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE TRIGGER require_full_kyc_for_payout_trg
  BEFORE INSERT OR UPDATE OF status, organizer_id ON organizer_payouts
  FOR EACH ROW EXECUTE FUNCTION require_full_kyc_for_payout();

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261211000041', 'organizer_pan_vault_and_payout_gate') ON CONFLICT DO NOTHING;

COMMIT;
