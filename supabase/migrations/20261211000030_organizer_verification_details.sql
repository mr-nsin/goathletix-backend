-- 0030: organiser verification details (GA-071 backend gap analysis; frontend "Path to verified" checklist).
--
-- Adds what the demo wizard collects that organizer_private (0022) does not hold:
--   organizer_bank_accounts   payout bank account. The FULL account number is never stored: the backend hands it to the payment
--                             provider and keeps only the last four digits plus the provider's account reference.
--   organizer_details         company / trust details (registration number, authorised signatory), GST legal name, onboarding answers.
--   organizer_private         gains pan_last4 (a plain column, kept in step by 0041 once the PAN moves to Vault) and gst_legal_name.
--
-- Rules respected: free events need none of this; paid events and payouts need a verified organiser (0029 gate, unchanged).
-- Additive and idempotent. No DROP, TRUNCATE or DELETE statements. Policies are created only when missing (see ga_policy below),
-- so a re-run changes nothing; to change a policy later, write a new migration.
--
-- Rollback hint (do NOT run unless you mean it, and only after exporting the data):
--   -- DROP TABLE organizer_bank_accounts; DROP TABLE organizer_details;
--   -- ALTER TABLE organizer_private DROP COLUMN pan_last4, DROP COLUMN gst_legal_name;   (pan_last4 would then have to be re-derived from the PAN)
--
-- Requires 0013 (is_organizer_admin, is_staff_session), 0022 (organizer_private), 0000 (update_modified_column).
-- NOT APPLIED from the repository: paste into the Supabase dashboard SQL editor and run.

BEGIN;

-- Session-local helper (lives in pg_temp, disappears when the session ends): create a policy only if its name is free.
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
-- 1. organizer_private: last four of the PAN (for display) and the GST legal name
-- ---------------------------------------------------------------------------
-- The full PAN stays in organizer_private.pan (0022), visible only to the organiser's admins and staff by RLS. UIs and logs must show
-- pan_last4 only. 0041 moves the PAN itself into Supabase Vault (owner decision Q7), and the separate FINAL file 0042 clears the plaintext.
ALTER TABLE organizer_private
  -- Deliberately NOT a generated column: it must survive the plaintext PAN being cleared (0042), so it is stored.
  ADD COLUMN IF NOT EXISTS pan_last4      text CHECK (pan_last4 IS NULL OR pan_last4 ~ '^[0-9A-Z]{4}$'),
  ADD COLUMN IF NOT EXISTS gst_legal_name text;

UPDATE organizer_private SET pan_last4 = right(pan, 4) WHERE pan IS NOT NULL AND pan_last4 IS NULL;

COMMENT ON COLUMN organizer_private.pan IS 'Sensitive. Show pan_last4 in UIs and never write the full value to logs, audit rows or notifications.';

-- ---------------------------------------------------------------------------
-- 2. organizer_bank_accounts: where entry fees are paid out
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS organizer_bank_accounts (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id         uuid NOT NULL REFERENCES organizers (id) ON DELETE CASCADE,
  account_holder       text NOT NULL CHECK (char_length(btrim(account_holder)) >= 2),
  bank_name            text NOT NULL CHECK (char_length(btrim(bank_name)) >= 2),
  ifsc                 text NOT NULL CHECK (ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  account_last4        text NOT NULL CHECK (account_last4 ~ '^[0-9]{4}$'),   -- the only part of the account number we keep
  upi_id               text CHECK (upi_id IS NULL OR char_length(upi_id) <= 60),
  provider             text CHECK (provider IN ('razorpay', 'stripe', 'cashfree', 'manual')),
  provider_account_ref text,                                                  -- the provider's fund-account id (a token, not the number)
  verification_status  text NOT NULL DEFAULT 'unverified'
                       CHECK (verification_status IN ('unverified', 'pending', 'verified', 'failed')),
  name_matches_pan     boolean,                                               -- result of the penny-drop / name-match check
  verified_at          timestamptz,
  is_primary           boolean NOT NULL DEFAULT true,
  created_by           uuid REFERENCES profiles (id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

-- One primary account per organiser.
CREATE UNIQUE INDEX IF NOT EXISTS organizer_bank_accounts_one_primary
  ON organizer_bank_accounts (organizer_id) WHERE is_primary;
CREATE INDEX IF NOT EXISTS idx_organizer_bank_accounts_org ON organizer_bank_accounts (organizer_id);

CREATE OR REPLACE TRIGGER update_organizer_bank_accounts_modtime
  BEFORE UPDATE ON organizer_bank_accounts FOR EACH ROW EXECUTE FUNCTION update_modified_column();

-- An organiser enters the account; only staff or the backend (service role) mark it verified or attach the provider reference.
CREATE OR REPLACE FUNCTION guard_organizer_bank_account()
RETURNS trigger AS $$
BEGIN
  IF NOT is_staff_session() THEN
    IF TG_OP = 'INSERT' THEN
      NEW.verification_status := 'unverified';
      NEW.name_matches_pan := NULL;
      NEW.verified_at := NULL;
      NEW.provider_account_ref := NULL;
      NEW.created_by := auth.uid();
    ELSE
      NEW.verification_status := OLD.verification_status;
      NEW.name_matches_pan := OLD.name_matches_pan;
      NEW.verified_at := OLD.verified_at;
      NEW.provider_account_ref := OLD.provider_account_ref;
      NEW.organizer_id := OLD.organizer_id;
      -- Changing the account itself sends it back to unverified.
      IF NEW.ifsc IS DISTINCT FROM OLD.ifsc OR NEW.account_last4 IS DISTINCT FROM OLD.account_last4
         OR NEW.account_holder IS DISTINCT FROM OLD.account_holder THEN
        NEW.verification_status := 'unverified';
        NEW.name_matches_pan := NULL;
        NEW.verified_at := NULL;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

CREATE OR REPLACE TRIGGER guard_organizer_bank_account_trg
  BEFORE INSERT OR UPDATE ON organizer_bank_accounts FOR EACH ROW EXECUTE FUNCTION guard_organizer_bank_account();

ALTER TABLE organizer_bank_accounts ENABLE ROW LEVEL SECURITY;
SELECT pg_temp.ga_policy('organizer_bank_accounts', 'Organiser admins read their bank accounts', 'SELECT',
  'is_organizer_admin(organizer_id, auth.uid())', NULL);
SELECT pg_temp.ga_policy('organizer_bank_accounts', 'Organiser admins add a bank account', 'INSERT',
  NULL, 'is_organizer_admin(organizer_id, auth.uid())');
SELECT pg_temp.ga_policy('organizer_bank_accounts', 'Organiser admins edit their bank account', 'UPDATE',
  'is_organizer_admin(organizer_id, auth.uid())', 'is_organizer_admin(organizer_id, auth.uid())');
-- No DELETE policy: removing an account that has been paid into is a backend operation.

-- ---------------------------------------------------------------------------
-- 3. organizer_details: company / trust details, onboarding answers
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS organizer_details (
  organizer_id           uuid PRIMARY KEY REFERENCES organizers (id) ON DELETE CASCADE,
  -- What the person said at sign-up (the demo's three cards). business_type in organizer_private is the verified legal form.
  declared_org_type      text CHECK (declared_org_type IN ('individual', 'company', 'trust')),
  event_types            text[] NOT NULL DEFAULT '{}',          -- 'Race or run', 'Tournament', 'Camp or clinic' ...
  events_organised       integer CHECK (events_organised BETWEEN 0 AND 5000),
  events_per_year        integer CHECK (events_per_year BETWEEN 1 AND 500),
  -- Company, LLP or trust only.
  registration_number    text CHECK (registration_number IS NULL OR char_length(registration_number) BETWEEN 5 AND 30),
  signatory_name         text,
  signatory_designation  text,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE TRIGGER update_organizer_details_modtime
  BEFORE UPDATE ON organizer_details FOR EACH ROW EXECUTE FUNCTION update_modified_column();

ALTER TABLE organizer_details ENABLE ROW LEVEL SECURITY;
SELECT pg_temp.ga_policy('organizer_details', 'Organiser admins manage their details', 'ALL',
  'is_organizer_admin(organizer_id, auth.uid())', 'is_organizer_admin(organizer_id, auth.uid())');

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261211000030', 'organizer_verification_details') ON CONFLICT DO NOTHING;

COMMIT;
