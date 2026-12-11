-- 0030: make the publish gates follow the three-tier organiser rule from 0029 (GA-070).
--
--   Free events : no KYC.
--   Paid events : the lite check (organizer_private.lite_verified_at) or full KYC.
--   Payouts     : full KYC, enforced by the payout code, not here.
--
-- Before this, 0023 asked for verified KYC on every platform event (free ones too) and 0028 asked for it on every
-- paid one. Only the KYC condition changes. Ticket type, refund policy, contact email and waiver are still required.
--
-- The gate runs when an event goes live. No client can write event_categories (backend and ingestion only), so a
-- backend endpoint that edits prices of a published event must repeat this check.

BEGIN;

-- One definition of "may sell paid entries", shared by both gates. SECURITY INVOKER: an organiser can read their
-- own organizer_private row and the service role reads everything.
CREATE OR REPLACE FUNCTION organizer_can_publish_paid(p_organizer uuid)
RETURNS boolean AS $$
  SELECT EXISTS (
    SELECT 1 FROM organizer_private
    WHERE organizer_id = p_organizer AND (kyc_status = 'verified' OR lite_verified_at IS NOT NULL)
  );
$$ LANGUAGE sql STABLE SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION check_event_publishable()
RETURNS trigger AS $$
DECLARE
  missing text[] := '{}';
  is_paid boolean;
BEGIN
  IF NEW.publication_status <> 'published' OR NEW.ticketing_mode <> 'platform' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.publication_status = 'published' AND OLD.ticketing_mode = 'platform' THEN
    RETURN NEW;   -- already live; editing a live event is not re-gated here
  END IF;
  -- Exempt only the dashboard SQL editor and GoAthletix moderators. NOT the service role: the backend
  -- publishes on an organiser's behalf, so it must pass the same gate.
  IF current_user IN ('postgres', 'supabase_admin') OR has_role(auth.uid(), 'moderator') THEN
    RETURN NEW;
  END IF;

  -- Any priced ticket makes the event paid, even when another category is free.
  is_paid := coalesce(NEW.price_min_inr, 0) > 0
    OR coalesce(NEW.price_max_inr, 0) > 0
    OR EXISTS (SELECT 1 FROM event_categories c WHERE c.event_id = NEW.id AND c.price_inr > 0);

  IF NEW.organizer_id IS NULL THEN
    missing := array_append(missing, 'an organiser');
  ELSIF is_paid AND NOT organizer_can_publish_paid(NEW.organizer_id) THEN
    missing := array_append(missing, 'organiser payment check');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM event_categories c WHERE c.event_id = NEW.id AND c.price_inr IS NOT NULL) THEN
    missing := array_append(missing, 'a priced ticket type');
  END IF;
  IF coalesce(btrim(NEW.refund_policy), '') = '' THEN missing := array_append(missing, 'refund policy'); END IF;
  IF NEW.contact_email IS NULL THEN missing := array_append(missing, 'contact email'); END IF;
  IF coalesce(btrim(NEW.waiver_text), '') = '' THEN missing := array_append(missing, 'participant waiver'); END IF;

  IF array_length(missing, 1) > 0 THEN
    RAISE EXCEPTION 'Event cannot be published yet. Missing: %', array_to_string(missing, ', ')
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
-- SECURITY INVOKER on purpose: as SECURITY DEFINER, current_user would always be the owner (postgres) and the
-- exemption above would let everyone through.
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

-- 0028's gate (also covers external listings by self-serve organisers): accept the lite check too.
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
     AND NOT organizer_can_publish_paid(NEW.organizer_id) THEN
    RAISE EXCEPTION 'organiser payment check is needed before a paid event can be published' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

COMMIT;
