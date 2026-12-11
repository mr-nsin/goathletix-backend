-- 0039: organiser audit log (GA-071 Phase 5, built early because Phases 2 and 3 already perform actions worth recording:
-- cancellations, refunds, coupon changes, waiver edits, manual and imported registrations, KYC edits).
--
-- Append-only, written by the backend (service role) after each mutation. Organiser owners and admins can read their own organiser's
-- trail. The `changes` column holds a small before/after of the fields that changed. NEVER put a PAN, a bank account number, an OTP or
-- an access token in it: store the field name and "changed" instead. Participant personal data belongs in the source table, not here.
--
-- Additive and idempotent. No DROP, TRUNCATE or DELETE statements. Retention is a policy decision for the owner (see the gap-analysis note).
-- Rollback hint (comments only):
--   -- DROP TABLE organizer_audit_log;
--
-- Requires 0013, 0031. NOT APPLIED from the repository.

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

CREATE TABLE IF NOT EXISTS organizer_audit_log (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organizer_id  uuid NOT NULL REFERENCES organizers (id) ON DELETE CASCADE,
  event_id      uuid REFERENCES events (id) ON DELETE SET NULL,
  actor_user_id uuid REFERENCES profiles (id) ON DELETE SET NULL,
  actor_kind    text NOT NULL DEFAULT 'user' CHECK (actor_kind IN ('user', 'system', 'api_key', 'staff')),
  action        text NOT NULL CHECK (action ~ '^[a-z_]+\.[a-z_]+$'),          -- 'coupon.create', 'registration.cancel', 'waiver.update'
  entity_type   text NOT NULL CHECK (char_length(entity_type) <= 60),
  entity_id     uuid,
  summary       text CHECK (char_length(summary) <= 300),
  changes       jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(changes) = 'object'),
  ip_address    inet,
  user_agent    text CHECK (char_length(user_agent) <= 300),
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_organizer_audit_org_created ON organizer_audit_log (organizer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_organizer_audit_event       ON organizer_audit_log (event_id, created_at DESC) WHERE event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_organizer_audit_entity      ON organizer_audit_log (entity_type, entity_id) WHERE entity_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_organizer_audit_actor       ON organizer_audit_log (actor_user_id) WHERE actor_user_id IS NOT NULL;

-- Append-only for everyone except staff sessions (needed for a data-protection erasure).
CREATE OR REPLACE FUNCTION protect_organizer_audit_log()
RETURNS trigger AS $$
BEGIN
  IF NOT is_staff_session() THEN
    RAISE EXCEPTION 'the audit log is append-only' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

CREATE OR REPLACE TRIGGER protect_organizer_audit_log_trg
  BEFORE UPDATE OR DELETE ON organizer_audit_log FOR EACH ROW EXECUTE FUNCTION protect_organizer_audit_log();

ALTER TABLE organizer_audit_log ENABLE ROW LEVEL SECURITY;
SELECT pg_temp.ga_policy('organizer_audit_log', 'Organiser admins read their audit log', 'SELECT',
  'is_organizer_admin(organizer_id, auth.uid())', NULL);
-- Inserts: backend only (service role). No client write policy.

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261211000039', 'organizer_audit_log') ON CONFLICT DO NOTHING;

COMMIT;
