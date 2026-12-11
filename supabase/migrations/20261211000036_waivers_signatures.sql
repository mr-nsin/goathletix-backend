-- 0036: waivers and signatures (GA-071 Phase 3).
--
-- Demo: an organiser keeps reusable waivers (name, text with merge fields, required or not, optional guardian clause for minors, applies to
-- all events or chosen events) and sees, per participant, whether each is signed. The database needs, in addition:
--   * the exact text a person agreed to, so editing a waiver later never rewrites history -> waiver_versions (written by a trigger)
--   * who signed, as participant or as guardian, how, when, and a hash of the text shown   -> waiver_signatures (append-only)
--   * the coverage figure (signed / active tickets) per waiver and event                   -> waiver_coverage()
--
-- Relationship to what exists: events.waiver_text / waiver_version (0023) is the single legacy per-event waiver, and tickets.waiver_version /
-- waiver_accepted_at record that one acceptance (the 0023 publish gate and tickets_confirmed_needs_waiver rely on them). They are left as
-- they are. A backend that records a signature for a required waiver should also stamp tickets.waiver_accepted_at, so the existing check
-- keeps passing; see the gap-analysis note for the migration path from event-level to organiser-level waivers.
--
-- Personal data: signer_name, guardian_name and ip_address. Organiser admins of the owning organiser, and the ticket holder, may read them.
-- Additive and idempotent. No DROP, TRUNCATE or DELETE statements.
-- Rollback hint (comments only):
--   -- DROP FUNCTION waiver_coverage(uuid); DROP TABLE waiver_signatures, waiver_events, waiver_versions, waivers;
--
-- Requires 0022, 0027, 0031. NOT APPLIED from the repository.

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
-- 1. waivers: the organiser's reusable waivers
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS waivers (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id         uuid NOT NULL REFERENCES organizers (id) ON DELETE CASCADE,
  name                 text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 3 AND 120),
  body                 text NOT NULL CHECK (char_length(body) BETWEEN 30 AND 20000),     -- merge fields: {name} {event} {team} {category} {date} {city}
  is_required          boolean NOT NULL DEFAULT true,                                     -- participants must accept it to register
  has_minor_clause     boolean NOT NULL DEFAULT false,
  guardian_body        text CHECK (char_length(guardian_body) <= 20000),
  applies_to_all_events boolean NOT NULL DEFAULT true,                                    -- false: only the events listed in waiver_events
  is_active            boolean NOT NULL DEFAULT true,                                     -- switch off instead of deleting: signatures keep pointing at it
  version              integer NOT NULL DEFAULT 1 CHECK (version > 0),                    -- bumped automatically when body or guardian_body change
  created_by           uuid REFERENCES profiles (id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT has_minor_clause OR char_length(btrim(coalesce(guardian_body, ''))) >= 20)
);
CREATE INDEX IF NOT EXISTS idx_waivers_organizer ON waivers (organizer_id, is_active);

CREATE OR REPLACE TRIGGER update_waivers_modtime
  BEFORE UPDATE ON waivers FOR EACH ROW EXECUTE FUNCTION update_modified_column();

-- waiver_versions: immutable text history, one row per version.
CREATE TABLE IF NOT EXISTS waiver_versions (
  waiver_id     uuid NOT NULL REFERENCES waivers (id) ON DELETE CASCADE,
  version       integer NOT NULL CHECK (version > 0),
  body          text NOT NULL,
  guardian_body text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (waiver_id, version)
);

-- Bump the version when the legal text changes (BEFORE), then store that version's text (AFTER).
CREATE OR REPLACE FUNCTION bump_waiver_version()
RETURNS trigger AS $$
BEGIN
  IF NEW.body IS DISTINCT FROM OLD.body OR NEW.guardian_body IS DISTINCT FROM OLD.guardian_body THEN
    NEW.version := OLD.version + 1;
  ELSE
    NEW.version := OLD.version;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

CREATE OR REPLACE TRIGGER bump_waiver_version_trg
  BEFORE UPDATE ON waivers FOR EACH ROW EXECUTE FUNCTION bump_waiver_version();

CREATE OR REPLACE FUNCTION snapshot_waiver_version()
RETURNS trigger AS $$
BEGIN
  INSERT INTO waiver_versions (waiver_id, version, body, guardian_body)
  VALUES (NEW.id, NEW.version, NEW.body, NEW.guardian_body)
  ON CONFLICT (waiver_id, version) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE TRIGGER snapshot_waiver_version_trg
  AFTER INSERT OR UPDATE ON waivers FOR EACH ROW EXECUTE FUNCTION snapshot_waiver_version();

-- ---------------------------------------------------------------------------
-- 2. waiver_events: which events a waiver covers when applies_to_all_events is false
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS waiver_events (
  waiver_id uuid NOT NULL REFERENCES waivers (id) ON DELETE CASCADE,
  event_id  uuid NOT NULL REFERENCES events (id)  ON DELETE CASCADE,
  PRIMARY KEY (waiver_id, event_id)
);
CREATE INDEX IF NOT EXISTS idx_waiver_events_event ON waiver_events (event_id);

-- A waiver can only be attached to its own organiser's events.
CREATE OR REPLACE FUNCTION guard_waiver_event()
RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM waivers w JOIN events e ON e.organizer_id = w.organizer_id
                 WHERE w.id = NEW.waiver_id AND e.id = NEW.event_id) THEN
    RAISE EXCEPTION 'event does not belong to the waiver organiser' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

CREATE OR REPLACE TRIGGER guard_waiver_event_trg
  BEFORE INSERT OR UPDATE ON waiver_events FOR EACH ROW EXECUTE FUNCTION guard_waiver_event();

-- ---------------------------------------------------------------------------
-- 3. waiver_signatures: append-only proof of acceptance
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS waiver_signatures (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  waiver_id        uuid NOT NULL,
  waiver_version   integer NOT NULL,
  event_id         uuid NOT NULL REFERENCES events (id)       ON DELETE RESTRICT,
  ticket_id        uuid NOT NULL REFERENCES tickets (id)      ON DELETE RESTRICT,
  participant_id   uuid NOT NULL REFERENCES participants (id) ON DELETE RESTRICT,
  signed_as        text NOT NULL DEFAULT 'participant' CHECK (signed_as IN ('participant', 'guardian')),
  signer_name      text NOT NULL CHECK (char_length(btrim(signer_name)) >= 2),
  guardian_relation text CHECK (char_length(guardian_relation) <= 40),
  method           text NOT NULL CHECK (method IN ('checkout', 'link', 'otp', 'offline')),   -- offline: an organiser recorded a paper or desk signature
  body_sha256      text NOT NULL CHECK (body_sha256 ~ '^[0-9a-f]{64}$'),                      -- hash of the merged text the person was shown
  ip_address       inet,
  user_agent       text CHECK (char_length(user_agent) <= 300),
  recorded_by      uuid REFERENCES profiles (id) ON DELETE SET NULL,                          -- organiser who recorded an offline signature
  signed_at        timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (waiver_id, waiver_version) REFERENCES waiver_versions (waiver_id, version) ON DELETE RESTRICT,
  UNIQUE (waiver_id, waiver_version, ticket_id, signed_as)
);
CREATE INDEX IF NOT EXISTS idx_waiver_signatures_event   ON waiver_signatures (event_id, waiver_id);
CREATE INDEX IF NOT EXISTS idx_waiver_signatures_ticket  ON waiver_signatures (ticket_id);
CREATE INDEX IF NOT EXISTS idx_waiver_signatures_waiver  ON waiver_signatures (waiver_id, signed_at DESC);
CREATE INDEX IF NOT EXISTS idx_waiver_signatures_participant ON waiver_signatures (participant_id);

-- Append-only: a signature is never edited or deleted from the application. Staff and the service role may still correct a row or erase
-- one for a data-protection request; the trigger lets those sessions through.
CREATE OR REPLACE FUNCTION protect_waiver_signature()
RETURNS trigger AS $$
BEGIN
  IF NOT is_staff_session() THEN
    RAISE EXCEPTION 'waiver signatures are append-only' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

CREATE OR REPLACE TRIGGER protect_waiver_signature_trg
  BEFORE UPDATE OR DELETE ON waiver_signatures FOR EACH ROW EXECUTE FUNCTION protect_waiver_signature();

-- ---------------------------------------------------------------------------
-- 4. Row level security
-- ---------------------------------------------------------------------------
ALTER TABLE waivers           ENABLE ROW LEVEL SECURITY;
ALTER TABLE waiver_versions   ENABLE ROW LEVEL SECURITY;
ALTER TABLE waiver_events     ENABLE ROW LEVEL SECURITY;
ALTER TABLE waiver_signatures ENABLE ROW LEVEL SECURITY;

SELECT pg_temp.ga_policy('waivers', 'Organiser admins manage their waivers', 'ALL',
  'is_organizer_admin(organizer_id, auth.uid())', 'is_organizer_admin(organizer_id, auth.uid())');

SELECT pg_temp.ga_policy('waiver_versions', 'Organiser admins read waiver history', 'SELECT',
  'EXISTS (SELECT 1 FROM waivers w WHERE w.id = waiver_versions.waiver_id AND is_organizer_admin(w.organizer_id, auth.uid()))', NULL);

SELECT pg_temp.ga_policy('waiver_events', 'Organiser admins manage waiver events', 'ALL',
  'EXISTS (SELECT 1 FROM waivers w WHERE w.id = waiver_events.waiver_id AND is_organizer_admin(w.organizer_id, auth.uid()))',
  'EXISTS (SELECT 1 FROM waivers w WHERE w.id = waiver_events.waiver_id AND is_organizer_admin(w.organizer_id, auth.uid()))');

SELECT pg_temp.ga_policy('waiver_signatures', 'Organiser admins and the signer read signatures', 'SELECT',
  'is_event_organizer_admin(event_id, auth.uid()) OR EXISTS (SELECT 1 FROM tickets t WHERE t.id = waiver_signatures.ticket_id AND (t.buyer_id = auth.uid() OR t.attendee_user_id = auth.uid()))', NULL);
-- Inserts: backend only (service role), so the text hash, IP address and method are trustworthy. No client write policy on signatures.

-- ---------------------------------------------------------------------------
-- 5. waiver_coverage: signed vs active tickets, per waiver that covers the event
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION waiver_coverage(p_event uuid)
RETURNS TABLE (waiver_id uuid, waiver_name text, is_required boolean, active_tickets bigint, signed_tickets bigint)
LANGUAGE sql STABLE
SET search_path = public, pg_temp
AS $$
  WITH active AS (
    SELECT t.id FROM tickets t WHERE t.event_id = p_event AND t.status IN ('reserved', 'confirmed', 'checked_in')
  ),
  covering AS (
    SELECT w.id, w.name, w.is_required
    FROM waivers w JOIN events e ON e.organizer_id = w.organizer_id AND e.id = p_event
    WHERE w.is_active
      AND (w.applies_to_all_events OR EXISTS (SELECT 1 FROM waiver_events we WHERE we.waiver_id = w.id AND we.event_id = p_event))
  )
  SELECT c.id, c.name, c.is_required,
         (SELECT count(*) FROM active),
         (SELECT count(DISTINCT s.ticket_id) FROM waiver_signatures s JOIN active a ON a.id = s.ticket_id WHERE s.waiver_id = c.id)
  FROM covering c
  ORDER BY c.name;
$$;

REVOKE ALL ON FUNCTION waiver_coverage(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION waiver_coverage(uuid) TO service_role;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261211000036', 'waivers_signatures') ON CONFLICT DO NOTHING;

COMMIT;
