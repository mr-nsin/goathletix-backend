-- 0029: confirmed three-tier organiser rule (GA-070, research "Organiser KYC and onboarding patterns").
--
--   Free events   : sign-in (verified email or phone) only. No KYC.
--   Paid events   : a "lite check" unlocks publishing and paid registration (PAN + bank name match + organiser type).
--                   Staff or the backend stamps organizer_private.lite_verified_at when the check passes.
--   Payouts       : kyc_status = 'verified' (provider KYC complete). Enforced by the payout code, not here.
--
-- Also: the application function is moved behind the backend. The API verifies the user's token with Supabase and calls
-- the function with the user id, so it is no longer reachable by clients directly. 0028's version relied on auth.uid(),
-- which is null for the backend's service-role connection.

-- ---------------------------------------------------------------------------
-- 1. Lite-check stamp, written only by staff / service role
-- ---------------------------------------------------------------------------
ALTER TABLE organizer_private
  ADD COLUMN IF NOT EXISTS lite_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS lite_verified_by uuid REFERENCES profiles (id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION guard_organizer_lite_check()
RETURNS trigger AS $$
BEGIN
  IF NOT is_staff_session() THEN
    IF TG_OP = 'INSERT' THEN
      NEW.lite_verified_at := NULL;
      NEW.lite_verified_by := NULL;
    ELSE
      NEW.lite_verified_at := OLD.lite_verified_at;
      NEW.lite_verified_by := OLD.lite_verified_by;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS guard_organizer_lite_check_trg ON organizer_private;
CREATE TRIGGER guard_organizer_lite_check_trg
  BEFORE INSERT OR UPDATE ON organizer_private FOR EACH ROW EXECUTE FUNCTION guard_organizer_lite_check();

-- ---------------------------------------------------------------------------
-- 2. Application function, now keyed on an explicit user and callable only by the backend
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS create_organizer_application(text, text, text, text, text, text, text, text, text, jsonb);

CREATE OR REPLACE FUNCTION create_organizer_application(
  p_user           uuid,
  p_name           text,
  p_contact_email  text,
  p_contact_phone  text,
  p_city           text,
  p_state          text,
  p_legal_name     text,
  p_business_type  text,
  p_pan            text DEFAULT NULL,
  p_gstin          text DEFAULT NULL,
  p_address        jsonb DEFAULT NULL
) RETURNS uuid AS $$
DECLARE
  new_id    uuid := gen_random_uuid();
  base_slug text;
BEGIN
  IF p_user IS NULL THEN
    RAISE EXCEPTION 'user is required' USING ERRCODE = '28000';
  END IF;
  IF coalesce(trim(p_name), '') = '' THEN
    RAISE EXCEPTION 'organiser name is required' USING ERRCODE = '22023';
  END IF;
  -- One organiser per account until decision D3 (one email, several roles) is settled.
  IF EXISTS (SELECT 1 FROM organizer_members WHERE user_id = p_user AND role = 'owner' AND status = 'active') THEN
    RAISE EXCEPTION 'this account already owns an organiser' USING ERRCODE = '23505';
  END IF;

  base_slug := coalesce(nullif(trim(both '-' FROM lower(regexp_replace(p_name, '[^a-zA-Z0-9]+', '-', 'g'))), ''), 'organizer');

  INSERT INTO organizers (id, name, slug, contact_email, contact_phone, city, state, claimed_at)
  VALUES (new_id, trim(p_name), base_slug || '-' || left(new_id::text, 6),
          p_contact_email, p_contact_phone, p_city, p_state, now());

  INSERT INTO organizer_members (organizer_id, user_id, role, status)
  VALUES (new_id, p_user, 'owner', 'active');

  -- PAN is optional at sign-up: a free-event organiser never needs it. kyc_status starts at 'not_started'
  -- and moves to 'submitted' when PAN is given.
  INSERT INTO organizer_private (organizer_id, legal_name, business_type, pan, gstin, registered_address, kyc_status)
  VALUES (new_id, p_legal_name, p_business_type, upper(p_pan), upper(p_gstin), p_address,
          CASE WHEN p_pan IS NULL THEN 'not_started' ELSE 'submitted' END);

  RETURN new_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION create_organizer_application(uuid, text, text, text, text, text, text, text, text, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION create_organizer_application(uuid, text, text, text, text, text, text, text, text, text, jsonb)
  TO service_role;

-- ---------------------------------------------------------------------------
-- 3. Publish gate: the lite check (or full KYC) unlocks paid events
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION require_kyc_for_paid_publish()
RETURNS trigger AS $$
BEGIN
  IF NEW.publication_status <> 'published'
     OR (TG_OP = 'UPDATE' AND OLD.publication_status = 'published')
     OR coalesce(NEW.price_min_inr, 0) <= 0
     OR NEW.organizer_id IS NULL
     OR is_staff_session() THEN
    RETURN NEW;
  END IF;

  IF EXISTS (SELECT 1 FROM organizer_members WHERE organizer_id = NEW.organizer_id AND status = 'active')
     AND NOT EXISTS (
       SELECT 1 FROM organizer_private
       WHERE organizer_id = NEW.organizer_id
         AND (lite_verified_at IS NOT NULL OR kyc_status = 'verified')
     ) THEN
    RAISE EXCEPTION 'organiser must pass the paid-event check before publishing a paid event' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;
