-- 0028: organiser applications, KYC documents, KYC review trail, paid-event publish gate.
--
-- Builds on 0013 (organizers, organizer_members, user_roles), 0021 (guard_seller_kyc) and 0022 (organizer_private).
-- Design: 04 Delivery/GA-070-organiser-accounts-and-kyc-design.md. Additive only: no existing row or column is changed.
--
-- Rule (pending owner confirmation of the free-event case):
--   draft events and free events          -> no KYC needed to publish
--   paid events (price_min_inr > 0)       -> organiser KYC must be 'verified' to publish
-- The gate applies only to organisers that have an active member, i.e. self-serve organisers. The 35 ingested organisers
-- have no members and keep publishing as before. Staff and the service role bypass it, so the backend must enforce the
-- same rule before calling the database with the service key.

-- ---------------------------------------------------------------------------
-- 1. Self-serve organiser application: one atomic step, runs as the signed-in user
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION create_organizer_application(
  p_name           text,
  p_contact_email  text,
  p_contact_phone  text,
  p_city           text,
  p_state          text,
  p_legal_name     text,
  p_business_type  text,
  p_pan            text,
  p_gstin          text DEFAULT NULL,
  p_address        jsonb DEFAULT NULL
) RETURNS uuid AS $$
DECLARE
  uid        uuid := auth.uid();
  new_id     uuid := gen_random_uuid();
  base_slug  text;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'sign in required' USING ERRCODE = '28000';
  END IF;
  IF coalesce(trim(p_name), '') = '' THEN
    RAISE EXCEPTION 'organiser name is required' USING ERRCODE = '22023';
  END IF;
  -- One organiser per account until decision D3 (one email, several roles) is settled.
  IF EXISTS (SELECT 1 FROM organizer_members WHERE user_id = uid AND role = 'owner' AND status = 'active') THEN
    RAISE EXCEPTION 'this account already owns an organiser' USING ERRCODE = '23505';
  END IF;

  base_slug := coalesce(nullif(trim(both '-' FROM lower(regexp_replace(p_name, '[^a-zA-Z0-9]+', '-', 'g'))), ''), 'organizer');

  INSERT INTO organizers (id, name, slug, contact_email, contact_phone, city, state, claimed_at)
  VALUES (new_id, trim(p_name), base_slug || '-' || left(new_id::text, 6),
          p_contact_email, p_contact_phone, p_city, p_state, now());

  INSERT INTO organizer_members (organizer_id, user_id, role, status)
  VALUES (new_id, uid, 'owner', 'active');

  -- The table CHECKs validate PAN and GSTIN format. guard_seller_kyc keeps the status at 'submitted' at most.
  INSERT INTO organizer_private (organizer_id, legal_name, business_type, pan, gstin, registered_address, kyc_status)
  VALUES (new_id, p_legal_name, p_business_type, upper(p_pan), upper(p_gstin), p_address, 'submitted');

  RETURN new_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION create_organizer_application(text, text, text, text, text, text, text, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION create_organizer_application(text, text, text, text, text, text, text, text, text, jsonb) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. KYC documents (files live in a private Storage bucket; only the path is stored here)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS organizer_kyc_documents (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id uuid NOT NULL REFERENCES organizers (id) ON DELETE CASCADE,
  doc_type     text NOT NULL CHECK (doc_type IN ('pan', 'gst_certificate', 'bank_proof', 'id_proof', 'event_permission')),
  storage_path text NOT NULL,
  status       text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'accepted', 'rejected')),
  review_note  text,
  reviewed_by  uuid REFERENCES profiles (id) ON DELETE SET NULL,
  reviewed_at  timestamptz,
  uploaded_by  uuid REFERENCES profiles (id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_organizer_kyc_documents_org ON organizer_kyc_documents (organizer_id, doc_type);

-- An organiser uploads; only staff review.
CREATE OR REPLACE FUNCTION guard_kyc_document()
RETURNS trigger AS $$
BEGIN
  IF NOT is_staff_session() THEN
    IF TG_OP = 'INSERT' THEN
      NEW.status := 'submitted';
      NEW.review_note := NULL;
      NEW.reviewed_by := NULL;
      NEW.reviewed_at := NULL;
      NEW.uploaded_by := auth.uid();
    ELSE
      NEW.status := OLD.status;
      NEW.review_note := OLD.review_note;
      NEW.reviewed_by := OLD.reviewed_by;
      NEW.reviewed_at := OLD.reviewed_at;
      NEW.organizer_id := OLD.organizer_id;
      NEW.doc_type := OLD.doc_type;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS guard_kyc_document_trg ON organizer_kyc_documents;
CREATE TRIGGER guard_kyc_document_trg
  BEFORE INSERT OR UPDATE ON organizer_kyc_documents FOR EACH ROW EXECUTE FUNCTION guard_kyc_document();

ALTER TABLE organizer_kyc_documents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Organiser admins read their KYC documents" ON organizer_kyc_documents;
CREATE POLICY "Organiser admins read their KYC documents"
  ON organizer_kyc_documents FOR SELECT USING (is_organizer_admin(organizer_id, auth.uid()));
DROP POLICY IF EXISTS "Organiser admins upload KYC documents" ON organizer_kyc_documents;
CREATE POLICY "Organiser admins upload KYC documents"
  ON organizer_kyc_documents FOR INSERT WITH CHECK (is_organizer_admin(organizer_id, auth.uid()));
DROP POLICY IF EXISTS "Organiser admins remove their rejected documents" ON organizer_kyc_documents;
CREATE POLICY "Organiser admins remove their rejected documents"
  ON organizer_kyc_documents FOR DELETE USING (is_organizer_admin(organizer_id, auth.uid()) AND status = 'rejected');

-- ---------------------------------------------------------------------------
-- 3. KYC review trail: every status change, who made it
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS organizer_kyc_events (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organizer_id uuid NOT NULL REFERENCES organizers (id) ON DELETE CASCADE,
  from_status  text,
  to_status    text NOT NULL,
  actor        uuid,
  note         text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_organizer_kyc_events_org ON organizer_kyc_events (organizer_id, created_at DESC);

CREATE OR REPLACE FUNCTION log_organizer_kyc_change()
RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.kyc_status IS DISTINCT FROM OLD.kyc_status THEN
    INSERT INTO organizer_kyc_events (organizer_id, from_status, to_status, actor, note)
    VALUES (NEW.organizer_id,
            CASE WHEN TG_OP = 'UPDATE' THEN OLD.kyc_status END,
            NEW.kyc_status, auth.uid(), NEW.kyc_notes);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- Named so it fires after guard_organizer_kyc_trg (triggers run in name order): the log records the guarded value.
DROP TRIGGER IF EXISTS zz_log_organizer_kyc_trg ON organizer_private;
CREATE TRIGGER zz_log_organizer_kyc_trg
  AFTER INSERT OR UPDATE OF kyc_status ON organizer_private FOR EACH ROW EXECUTE FUNCTION log_organizer_kyc_change();

ALTER TABLE organizer_kyc_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Organiser admins read their KYC history" ON organizer_kyc_events;
CREATE POLICY "Organiser admins read their KYC history"
  ON organizer_kyc_events FOR SELECT USING (is_organizer_admin(organizer_id, auth.uid()));
-- No client write policy: rows come from the trigger above.

-- ---------------------------------------------------------------------------
-- 4. Paid-event publish gate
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

  -- Only self-serve organisers (at least one active member). Ingested listings are not gated.
  IF EXISTS (SELECT 1 FROM organizer_members WHERE organizer_id = NEW.organizer_id AND status = 'active')
     AND NOT EXISTS (SELECT 1 FROM organizer_private WHERE organizer_id = NEW.organizer_id AND kyc_status = 'verified') THEN
    RAISE EXCEPTION 'organiser KYC must be verified before a paid event can be published' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS require_kyc_for_paid_publish_trg ON events;
CREATE TRIGGER require_kyc_for_paid_publish_trg
  BEFORE INSERT OR UPDATE OF publication_status ON events FOR EACH ROW EXECUTE FUNCTION require_kyc_for_paid_publish();
