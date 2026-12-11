-- 0031: event editor extras, per-event settings, custom fees and add-ons (GA-071 Phase 1).
--
-- Gives a home to what the demo keeps in `eventCfg` / the saved event row:
--   event_settings      one row per event: registration control, attendee rights, organiser tools, notification channels, cancellation rules
--   event_fee_items     custom fees (late surcharge, delivery) and opt-in add-ons, each a name and an amount
--   event_custom_tabs   organiser-defined tabs on the public event page
--   event_surveys       pre- and post-event survey questions (the answers are a later phase, see the gap-analysis note)
--   events              SEO and link columns (title, description, keywords, noindex, Meta Pixel id, news link; results_url exists since 0016)
--
-- Already in the schema, so NOT duplicated: event_faqs (0023), event_media (0017), events.youtube_url (0026), events.refund_policy (0022),
-- events.venue_notes (directions, 0023), events.contact_email / contact_phone (support), events.social_share_image_url (0025),
-- events.fee_paid_by and platform_fee_pct (0022: "absorb fees" is fee_paid_by = 'organizer'), event_referral_goals (0025).
--
-- Also defines is_event_organizer_admin(event, user), used by the policies of 0031 to 0039.
--
-- Additive and idempotent. No DROP, TRUNCATE or DELETE statements.
-- Rollback hint (comments only):
--   -- DROP TABLE event_settings, event_fee_items, event_custom_tabs, event_surveys;
--   -- ALTER TABLE events DROP COLUMN seo_title, DROP COLUMN seo_description, DROP COLUMN seo_keywords, DROP COLUMN noindex,
--   --   DROP COLUMN meta_pixel_id, DROP COLUMN news_url;
--   -- DROP FUNCTION is_event_organizer_admin(uuid, uuid);
--
-- Requires 0013, 0022, 0023. Run after 0030. NOT APPLIED from the repository.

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
-- 0. Shared helper: is this user an owner/admin of the organiser that owns the event?
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION is_event_organizer_admin(target_event uuid, target_user uuid)
RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM events e WHERE e.id = target_event AND is_organizer_admin(e.organizer_id, target_user));
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION is_event_organizer_admin(uuid, uuid) FROM PUBLIC;
-- anon needs EXECUTE too, because RLS policies call it while evaluating a browser query. It returns only a boolean.
GRANT EXECUTE ON FUNCTION is_event_organizer_admin(uuid, uuid) TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 1. events: SEO and links
-- ---------------------------------------------------------------------------
ALTER TABLE events
  ADD COLUMN IF NOT EXISTS seo_title       text CHECK (char_length(seo_title) <= 70),
  ADD COLUMN IF NOT EXISTS seo_description text CHECK (char_length(seo_description) <= 200),
  ADD COLUMN IF NOT EXISTS seo_keywords    text,
  ADD COLUMN IF NOT EXISTS noindex         boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS meta_pixel_id   text CHECK (meta_pixel_id IS NULL OR meta_pixel_id ~ '^[0-9]{5,20}$'),
  ADD COLUMN IF NOT EXISTS news_url        text;   -- results_url already exists (0016)

COMMENT ON COLUMN events.noindex IS 'When true the event page is served with robots noindex and left out of the sitemap. Public discovery lists must still filter on visibility and publication_status.';

-- ---------------------------------------------------------------------------
-- 2. event_settings: one row per event. A missing row means "all defaults" (the same defaults as the column defaults below).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS event_settings (
  event_id                 uuid PRIMARY KEY REFERENCES events (id) ON DELETE CASCADE,
  -- Registration control
  registration_open        boolean NOT NULL DEFAULT true,
  show_remaining           boolean NOT NULL DEFAULT false,
  buyer_details_only       boolean NOT NULL DEFAULT false,   -- ask only the buyer, not every participant
  application_based        boolean NOT NULL DEFAULT false,   -- organiser approves each person before they can pay
  restricted               boolean NOT NULL DEFAULT false,   -- invite only (link or code)
  -- Attendee rights
  participants_can_edit    boolean NOT NULL DEFAULT true,
  edit_locked_at           timestamptz,                      -- after this moment edits are refused (NULL = never locked)
  allow_transfer           boolean NOT NULL DEFAULT false,
  allow_cancellation       boolean NOT NULL DEFAULT false,
  refund_on_cancel         boolean NOT NULL DEFAULT false,
  -- Cancellation window, applied when allow_cancellation is on: [{"days_before": 14, "refund_pct": 100}, {"days_before": 7, "refund_pct": 50}]
  cancellation_rules       jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(cancellation_rules) = 'array'),
  -- Organiser tools
  allow_offline_registration boolean NOT NULL DEFAULT true,
  allow_bulk_upload        boolean NOT NULL DEFAULT false,
  allow_coupons            boolean NOT NULL DEFAULT true,
  -- Notification channels (SMS and WhatsApp stay off until a provider is contracted)
  notify_email             boolean NOT NULL DEFAULT true,
  notify_sms               boolean NOT NULL DEFAULT false,
  notify_whatsapp          boolean NOT NULL DEFAULT false,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE TRIGGER update_event_settings_modtime
  BEFORE UPDATE ON event_settings FOR EACH ROW EXECUTE FUNCTION update_modified_column();

-- ---------------------------------------------------------------------------
-- 3. event_fee_items: custom fees and add-ons
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS event_fee_items (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id   uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('custom_fee', 'addon')),   -- custom_fee is always charged; addon is opt-in
  name       text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 80),
  amount_inr integer NOT NULL CHECK (amount_inr >= 0),
  is_active  boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, kind, name)
);
CREATE INDEX IF NOT EXISTS idx_event_fee_items_event ON event_fee_items (event_id, kind, sort_order);

CREATE OR REPLACE TRIGGER update_event_fee_items_modtime
  BEFORE UPDATE ON event_fee_items FOR EACH ROW EXECUTE FUNCTION update_modified_column();

-- ---------------------------------------------------------------------------
-- 4. event_custom_tabs and event_surveys
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS event_custom_tabs (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id   uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  title      text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 60),
  body       text NOT NULL DEFAULT '' CHECK (char_length(body) <= 20000),   -- plain text or sanitised markdown; never trusted HTML
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_event_custom_tabs_event ON event_custom_tabs (event_id, sort_order);

CREATE OR REPLACE TRIGGER update_event_custom_tabs_modtime
  BEFORE UPDATE ON event_custom_tabs FOR EACH ROW EXECUTE FUNCTION update_modified_column();

CREATE TABLE IF NOT EXISTS event_surveys (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id   uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  phase      text NOT NULL CHECK (phase IN ('pre', 'post')),
  is_enabled boolean NOT NULL DEFAULT false,
  questions  jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(questions) = 'array'),   -- ["How did you hear about us?", ...]
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, phase)
);

CREATE OR REPLACE TRIGGER update_event_surveys_modtime
  BEFORE UPDATE ON event_surveys FOR EACH ROW EXECUTE FUNCTION update_modified_column();

-- ---------------------------------------------------------------------------
-- 5. Row level security
--    Public pieces follow the parent event's visibility (the same EXISTS-on-events pattern as 0022). Organiser admins manage them.
--    Surveys are organiser-only: participants get their questions through the backend after registering.
-- ---------------------------------------------------------------------------
ALTER TABLE event_settings    ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_fee_items   ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_custom_tabs ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_surveys     ENABLE ROW LEVEL SECURITY;

SELECT pg_temp.ga_policy('event_settings', 'Settings follow event visibility', 'SELECT',
  'EXISTS (SELECT 1 FROM events e WHERE e.id = event_settings.event_id)', NULL);
SELECT pg_temp.ga_policy('event_settings', 'Organiser admins manage event settings', 'ALL',
  'is_event_organizer_admin(event_id, auth.uid())', 'is_event_organizer_admin(event_id, auth.uid())');

SELECT pg_temp.ga_policy('event_fee_items', 'Fees follow event visibility', 'SELECT',
  'is_active AND EXISTS (SELECT 1 FROM events e WHERE e.id = event_fee_items.event_id)', NULL);
SELECT pg_temp.ga_policy('event_fee_items', 'Organiser admins manage fees', 'ALL',
  'is_event_organizer_admin(event_id, auth.uid())', 'is_event_organizer_admin(event_id, auth.uid())');

SELECT pg_temp.ga_policy('event_custom_tabs', 'Tabs follow event visibility', 'SELECT',
  'EXISTS (SELECT 1 FROM events e WHERE e.id = event_custom_tabs.event_id)', NULL);
SELECT pg_temp.ga_policy('event_custom_tabs', 'Organiser admins manage tabs', 'ALL',
  'is_event_organizer_admin(event_id, auth.uid())', 'is_event_organizer_admin(event_id, auth.uid())');

SELECT pg_temp.ga_policy('event_surveys', 'Organiser admins manage surveys', 'ALL',
  'is_event_organizer_admin(event_id, auth.uid())', 'is_event_organizer_admin(event_id, auth.uid())');

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261211000031', 'event_editor_settings_fees') ON CONFLICT DO NOTHING;

COMMIT;
