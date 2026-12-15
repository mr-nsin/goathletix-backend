-- 0042 FINAL: clear the legacy plaintext PAN. *** RUN THIS ONLY AFTER YOU HAVE VERIFIED THAT DECRYPTION WORKS. ***
--
-- This is the one step in the GA-071 set that destroys data: it sets organizer_private.pan to NULL for rows whose PAN is safely in
-- Supabase Vault. After it runs, the only copy of those PANs is the encrypted one, so a broken Vault means lost PANs (organisers would
-- have to re-enter them). Do not run it on the same day as 0041 unless you have done the checks below.
--
-- Checks to do first (read-only, run them in the SQL editor after 0041):
--   1. Every plaintext row has a secret:
--        select count(*) filter (where pan is not null and pan_secret_id is null) as not_backfilled,
--               count(*) filter (where pan is not null and pan_secret_id is not null) as ready_to_clear
--        from organizer_private;                                          -- not_backfilled must be 0
--   2. Decryption returns the same value as the plaintext (never prints the PAN, only counts):
--        select count(*) as matching from organizer_private p join vault.decrypted_secrets d on d.id = p.pan_secret_id
--        where d.decrypted_secret = upper(btrim(p.pan));                  -- must equal ready_to_clear above
--   3. The backend function works and audits:
--        select length(get_organizer_pan('<an organizer id with a PAN>', null, 'support'));                  -- 10
--        select action, changes from organizer_audit_log where action = 'kyc.pan_read' order by id desc limit 1;   -- source: vault
--   4. Take a database backup (dashboard, Database, Backups) or a point-in-time marker.
--
-- The DO block below repeats checks 1 and 2 and refuses to proceed if either fails, so it clears nothing in that case.
--
-- Rollback: none for the cleared rows (the plaintext is gone). To get a PAN back, read it with get_organizer_pan().
-- Not idempotent in effect, but safe to re-run: a second run finds nothing left to clear.
-- Requires 0041. NOT APPLIED from the repository.

BEGIN;

DO $$
DECLARE
  v_not_backfilled integer;
  v_ready          integer;
  v_matching       integer;
BEGIN
  SELECT count(*) INTO v_not_backfilled FROM organizer_private WHERE pan IS NOT NULL AND pan_secret_id IS NULL;
  IF v_not_backfilled > 0 THEN
    RAISE EXCEPTION 'Refusing to clear: % plaintext PAN(s) have no Vault secret. Re-run the backfill in 0041.', v_not_backfilled;
  END IF;

  SELECT count(*) INTO v_ready FROM organizer_private WHERE pan IS NOT NULL AND pan_secret_id IS NOT NULL;
  SELECT count(*) INTO v_matching
  FROM organizer_private p JOIN vault.decrypted_secrets d ON d.id = p.pan_secret_id
  WHERE p.pan IS NOT NULL AND d.decrypted_secret = upper(btrim(p.pan));
  IF v_matching <> v_ready THEN
    RAISE EXCEPTION 'Refusing to clear: only % of % PAN(s) decrypt to the stored value.', v_matching, v_ready;
  END IF;
END $$;

-- Qualified: only rows whose encrypted copy decrypts to exactly the plaintext being removed.
UPDATE organizer_private p
   SET pan = NULL
  FROM vault.decrypted_secrets d
 WHERE d.id = p.pan_secret_id
   AND p.pan IS NOT NULL
   AND d.decrypted_secret = upper(btrim(p.pan));

COMMENT ON COLUMN organizer_private.pan IS 'Always NULL after migration 0042. The PAN is in Supabase Vault: read it with get_organizer_pan() (service role, audited). Show pan_last4 in UIs.';

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261211000042', 'FINAL_clear_plaintext_pan') ON CONFLICT DO NOTHING;

COMMIT;
