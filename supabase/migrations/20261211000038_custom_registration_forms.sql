-- 0038: custom registration forms (GA-071 Phase 3, form builder).
--
-- event_form_fields (0022) and registration_answers (0027) already model organiser-defined questions and the answers. The demo's builder
-- has eight question types; this is how each maps, and what is missing:
--   text          -> field_type 'text'
--   choice        -> 'select' (options jsonb = ["Option one", "Option two"])
--   checkbox      -> 'checkbox'
--   file          -> 'file'
--   tshirt        -> 'tshirt_size'
--   emergency     -> 'emergency_contact'
--   dob           -> 'date' with semantic = 'dob'      (NEW column: the backend uses the answer for the age check and participants.birth_date)
--   roster        -> 'textarea' with semantic = 'roster' and max_items  (NEW columns: the backend stores the members in ticket_roster_members, 0033)
-- The CHECK on field_type is deliberately not widened (that would mean replacing a constraint); `semantic` carries the two extra meanings.
--
-- Also fixed here: event_form_fields has a read policy but NO write policy (0022), so an organiser could not save a form from the
-- browser path. They get a manage policy for their own events. is_sensitive moves to the field so a medical question marks its answers.
--
-- Built-in presets (individual, doubles, team) and the sport defaults are UI constants and need no table.
-- Additive and idempotent. No DROP, TRUNCATE or DELETE statements.
-- Rollback hint (comments only):
--   -- ALTER TABLE event_form_fields DROP COLUMN semantic, DROP COLUMN max_items, DROP COLUMN is_sensitive;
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

ALTER TABLE event_form_fields
  ADD COLUMN IF NOT EXISTS semantic     text CHECK (semantic IN ('dob', 'roster')),
  ADD COLUMN IF NOT EXISTS max_items    smallint CHECK (max_items BETWEEN 2 AND 30),     -- roster size
  ADD COLUMN IF NOT EXISTS is_sensitive boolean NOT NULL DEFAULT false;                  -- copied to registration_answers.is_sensitive

DO $$ BEGIN
  ALTER TABLE event_form_fields ADD CONSTRAINT event_form_fields_semantic_type CHECK (
    semantic IS NULL
    OR (semantic = 'dob'    AND field_type = 'date'     AND max_items IS NULL)
    OR (semantic = 'roster' AND field_type = 'textarea' AND max_items IS NOT NULL));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE event_form_fields ADD CONSTRAINT event_form_fields_options_shape CHECK (
    options IS NULL OR jsonb_typeof(options) = 'array');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS idx_event_form_fields_event ON event_form_fields (event_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_event_form_fields_category ON event_form_fields (category_id) WHERE category_id IS NOT NULL;

-- A field scoped to a ticket type must point at a ticket type of the same event.
CREATE OR REPLACE FUNCTION guard_form_field_category()
RETURNS trigger AS $$
BEGIN
  IF NEW.category_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM event_categories c WHERE c.id = NEW.category_id AND c.event_id = NEW.event_id) THEN
    RAISE EXCEPTION 'ticket type does not belong to the form event' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

CREATE OR REPLACE TRIGGER guard_form_field_category_trg
  BEFORE INSERT OR UPDATE OF category_id, event_id ON event_form_fields
  FOR EACH ROW EXECUTE FUNCTION guard_form_field_category();

-- RLS is already enabled on event_form_fields (0022) with a read policy; add the missing write policy.
ALTER TABLE event_form_fields ENABLE ROW LEVEL SECURITY;
SELECT pg_temp.ga_policy('event_form_fields', 'Organiser admins manage registration forms', 'ALL',
  'is_event_organizer_admin(event_id, auth.uid())', 'is_event_organizer_admin(event_id, auth.uid())');

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261211000038', 'custom_registration_forms') ON CONFLICT DO NOTHING;

COMMIT;
