-- 0037: certificates, ticket design and participant-number scheme (GA-071 Phase 3).
--
-- Demo -> database:
--   CertTemplate (name, kind, title, body, signatory, accent, orientation, logo, flags, covers events)
--                                       certificate_templates + certificate_template_events (NEW). The logo is a Storage path, not a data URL.
--   (not in the demo yet) an issued certificate: who got which, a verification code, the rendered file
--                                       certificate_issues (NEW). tickets.certificate_url (0022) can mirror the latest file.
--   TicketDesign (accent, theme, logo, fields, qr, tagline, note), per event
--                                       event_ticket_designs (NEW)
--   NumberScheme (prefix, start, digits, ranges per category, card look), per event, numbers are OPTIONAL and off by default
--                                       event_number_schemes (NEW). The numbers themselves are tickets.bib_number (0022, unique per event).
-- Not stored: the merge-field list, the SVG rendering and the sample previews. They are UI code.
--
-- Allocating participant numbers is done by the backend from the scheme. tickets_bib_per_event (unique per event) is the guard against
-- two allocations picking the same number: on a unique violation the backend takes the next free number and retries.
--
-- Additive and idempotent. No DROP, TRUNCATE or DELETE statements.
-- Rollback hint (comments only):
--   -- DROP TABLE certificate_issues, certificate_template_events, certificate_templates, event_ticket_designs, event_number_schemes;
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
-- 1. certificate_templates and the events each covers
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS certificate_templates (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id          uuid NOT NULL REFERENCES organizers (id) ON DELETE CASCADE,
  name                  text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 3 AND 120),
  kind                  text NOT NULL CHECK (kind IN ('participation', 'finisher', 'winner')),
  title                 text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 3 AND 120),
  body                  text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 15 AND 2000),   -- merge fields {name} {event} {team} {category} {date} {city} {position} {result}
  signatory_name        text NOT NULL CHECK (char_length(btrim(signatory_name)) >= 2),
  signatory_role        text,
  accent                text NOT NULL DEFAULT '#2C3D8F' CHECK (accent ~ '^#[0-9a-fA-F]{6}$'),
  orientation           text NOT NULL DEFAULT 'landscape' CHECK (orientation IN ('landscape', 'portrait')),
  logo_path             text,                                   -- private Storage bucket path; images are never stored inline
  show_team             boolean NOT NULL DEFAULT false,
  show_position         boolean NOT NULL DEFAULT false,
  show_result           boolean NOT NULL DEFAULT false,
  result_label          text NOT NULL DEFAULT 'Result' CHECK (char_length(result_label) <= 30),   -- 'Time', 'Score', 'Points', 'Distance'
  applies_to_all_events boolean NOT NULL DEFAULT false,
  is_active             boolean NOT NULL DEFAULT true,
  created_by            uuid REFERENCES profiles (id) ON DELETE SET NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_certificate_templates_org ON certificate_templates (organizer_id, is_active);

CREATE OR REPLACE TRIGGER update_certificate_templates_modtime
  BEFORE UPDATE ON certificate_templates FOR EACH ROW EXECUTE FUNCTION update_modified_column();

CREATE TABLE IF NOT EXISTS certificate_template_events (
  template_id uuid NOT NULL REFERENCES certificate_templates (id) ON DELETE CASCADE,
  event_id    uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  PRIMARY KEY (template_id, event_id)
);
CREATE INDEX IF NOT EXISTS idx_certificate_template_events_event ON certificate_template_events (event_id);

CREATE OR REPLACE FUNCTION guard_certificate_template_event()
RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM certificate_templates c JOIN events e ON e.organizer_id = c.organizer_id
                 WHERE c.id = NEW.template_id AND e.id = NEW.event_id) THEN
    RAISE EXCEPTION 'event does not belong to the template organiser' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

CREATE OR REPLACE TRIGGER guard_certificate_template_event_trg
  BEFORE INSERT OR UPDATE ON certificate_template_events FOR EACH ROW EXECUTE FUNCTION guard_certificate_template_event();

-- ---------------------------------------------------------------------------
-- 2. certificate_issues: one issued certificate per template and ticket
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS certificate_issues (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id       uuid NOT NULL REFERENCES certificate_templates (id) ON DELETE RESTRICT,
  event_id          uuid NOT NULL REFERENCES events (id)       ON DELETE RESTRICT,
  ticket_id         uuid NOT NULL REFERENCES tickets (id)      ON DELETE RESTRICT,
  participant_id    uuid NOT NULL REFERENCES participants (id) ON DELETE RESTRICT,
  position          smallint CHECK (position > 0),
  result_text       text CHECK (char_length(result_text) <= 60),         -- '1:42:10', '21-18, 21-15', '14 points'
  verification_code text NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(9), 'hex'),   -- printed on the certificate; a public check page looks it up
  storage_path      text,                                                -- the rendered PDF or image in the private bucket
  status            text NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'revoked')),
  issued_by         uuid REFERENCES profiles (id) ON DELETE SET NULL,
  issued_at         timestamptz NOT NULL DEFAULT now(),
  emailed_at        timestamptz,
  revoked_at        timestamptz,
  revoke_reason     text CHECK (char_length(revoke_reason) <= 200),
  UNIQUE (template_id, ticket_id)
);
CREATE INDEX IF NOT EXISTS idx_certificate_issues_event       ON certificate_issues (event_id, issued_at DESC);
CREATE INDEX IF NOT EXISTS idx_certificate_issues_ticket      ON certificate_issues (ticket_id);
CREATE INDEX IF NOT EXISTS idx_certificate_issues_participant ON certificate_issues (participant_id);

-- ---------------------------------------------------------------------------
-- 3. event_ticket_designs and event_number_schemes (one row per event)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS event_ticket_designs (
  event_id   uuid PRIMARY KEY REFERENCES events (id) ON DELETE CASCADE,
  accent     text NOT NULL DEFAULT '#2C3D8F' CHECK (accent ~ '^#[0-9a-fA-F]{6}$'),
  theme      text NOT NULL DEFAULT 'light' CHECK (theme IN ('light', 'dark', 'brand')),
  logo_path  text,
  fields     text[] NOT NULL DEFAULT ARRAY['name', 'ticket', 'category', 'team', 'date', 'city']
             CHECK (fields <@ ARRAY['name', 'ticket', 'category', 'team', 'number', 'date', 'city', 'order']::text[]),
  show_qr    boolean NOT NULL DEFAULT true,
  tagline    text CHECK (char_length(tagline) <= 120),
  note       text NOT NULL DEFAULT 'Show this pass and a photo ID at check-in.' CHECK (char_length(note) <= 300),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE TRIGGER update_event_ticket_designs_modtime
  BEFORE UPDATE ON event_ticket_designs FOR EACH ROW EXECUTE FUNCTION update_modified_column();

CREATE TABLE IF NOT EXISTS event_number_schemes (
  event_id      uuid PRIMARY KEY REFERENCES events (id) ON DELETE CASCADE,
  enabled       boolean NOT NULL DEFAULT false,                 -- participant numbers are optional; off unless the organiser wants them
  prefix        text NOT NULL DEFAULT '' CHECK (char_length(prefix) <= 4),
  start_number  integer NOT NULL DEFAULT 1001 CHECK (start_number >= 0),
  pad_digits    smallint NOT NULL DEFAULT 0 CHECK (pad_digits BETWEEN 0 AND 6),
  -- Reserved blocks per division: [{"division_id": "<uuid>", "start": 1, "end": 99}]. Overlaps and unknown divisions are rejected by the API.
  ranges        jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(ranges) = 'array'),
  accent        text NOT NULL DEFAULT '#2C3D8F' CHECK (accent ~ '^#[0-9a-fA-F]{6}$'),
  show_name     boolean NOT NULL DEFAULT true,
  show_category boolean NOT NULL DEFAULT true,
  show_team     boolean NOT NULL DEFAULT true,
  show_event    boolean NOT NULL DEFAULT true,
  card_size     text NOT NULL DEFAULT 'card' CHECK (card_size IN ('card', 'large')),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE TRIGGER update_event_number_schemes_modtime
  BEFORE UPDATE ON event_number_schemes FOR EACH ROW EXECUTE FUNCTION update_modified_column();

-- ---------------------------------------------------------------------------
-- 4. Row level security
-- ---------------------------------------------------------------------------
ALTER TABLE certificate_templates       ENABLE ROW LEVEL SECURITY;
ALTER TABLE certificate_template_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE certificate_issues          ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_ticket_designs        ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_number_schemes        ENABLE ROW LEVEL SECURITY;

SELECT pg_temp.ga_policy('certificate_templates', 'Organiser admins manage certificate templates', 'ALL',
  'is_organizer_admin(organizer_id, auth.uid())', 'is_organizer_admin(organizer_id, auth.uid())');

SELECT pg_temp.ga_policy('certificate_template_events', 'Organiser admins manage template events', 'ALL',
  'EXISTS (SELECT 1 FROM certificate_templates c WHERE c.id = certificate_template_events.template_id AND is_organizer_admin(c.organizer_id, auth.uid()))',
  'EXISTS (SELECT 1 FROM certificate_templates c WHERE c.id = certificate_template_events.template_id AND is_organizer_admin(c.organizer_id, auth.uid()))');

SELECT pg_temp.ga_policy('certificate_issues', 'Organiser admins and the holder read certificates', 'SELECT',
  'status = ''issued'' AND (is_event_organizer_admin(event_id, auth.uid()) OR EXISTS (SELECT 1 FROM tickets t WHERE t.id = certificate_issues.ticket_id AND (t.buyer_id = auth.uid() OR t.attendee_user_id = auth.uid())))', NULL);
-- Issuing is a backend operation (it renders the file and stamps tickets.certificate_url). The public verify page reads through the backend.

SELECT pg_temp.ga_policy('event_ticket_designs', 'Ticket designs follow event visibility', 'SELECT',
  'EXISTS (SELECT 1 FROM events e WHERE e.id = event_ticket_designs.event_id)', NULL);
SELECT pg_temp.ga_policy('event_ticket_designs', 'Organiser admins manage ticket designs', 'ALL',
  'is_event_organizer_admin(event_id, auth.uid())', 'is_event_organizer_admin(event_id, auth.uid())');

SELECT pg_temp.ga_policy('event_number_schemes', 'Organiser admins manage number schemes', 'ALL',
  'is_event_organizer_admin(event_id, auth.uid())', 'is_event_organizer_admin(event_id, auth.uid())');

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261211000037', 'certificates_and_designs') ON CONFLICT DO NOTHING;

COMMIT;
