-- Growth tools: tracking links (campaigns, affiliates, referrals), link attribution on orders, and the lucky draw.
-- NOT applied. Run by hand in the Supabase SQL editor. Idempotent and additive: safe to run twice.
-- The backend uses the service-role key, so the new tables have RLS enabled and NO public policies on purpose.
-- Code degrades if this has not been run: the screens show "not set up yet" and bookings are unaffected.
--
-- Rollback notes (manual, not run here): drop the three tables and orders.source_code.

BEGIN;

-- 1. Which tracking link a booking came through (the ?ref= code), copied from the event page at checkout.
ALTER TABLE IF EXISTS orders ADD COLUMN IF NOT EXISTS source_code text CHECK (source_code IS NULL OR char_length(source_code) <= 40);
CREATE INDEX IF NOT EXISTS idx_orders_event_source_code ON orders (event_context_id, source_code) WHERE source_code IS NOT NULL;

-- 2. Tracking links: one named code per event. kind: campaign (a free label), affiliate (a person), referral (for participants to share).
CREATE TABLE IF NOT EXISTS organiser_tracking_links (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id     uuid NOT NULL REFERENCES organizers (id) ON DELETE CASCADE,
  event_id         uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  kind             text NOT NULL CHECK (kind IN ('campaign', 'affiliate', 'referral')),
  name             text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 80),
  code             text NOT NULL CHECK (code ~ '^[a-z0-9][a-z0-9-]{2,29}$'),
  contact_name     text CHECK (char_length(contact_name) <= 80),
  contact_email    text CHECK (char_length(contact_email) <= 160),
  -- A note for the organiser's own books. No money moves through GoAthletix.
  commission_type  text NOT NULL DEFAULT 'none' CHECK (commission_type IN ('none', 'percent', 'flat')),
  commission_value integer NOT NULL DEFAULT 0 CHECK (commission_value >= 0),
  note             text CHECK (char_length(note) <= 300),
  is_active        boolean NOT NULL DEFAULT true,
  created_by       uuid REFERENCES profiles (id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, code)
);
CREATE INDEX IF NOT EXISTS idx_tracking_links_org ON organiser_tracking_links (organizer_id, created_at DESC);
ALTER TABLE organiser_tracking_links ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS update_organiser_tracking_links_modtime ON organiser_tracking_links;
CREATE TRIGGER update_organiser_tracking_links_modtime
  BEFORE UPDATE ON organiser_tracking_links FOR EACH ROW EXECUTE FUNCTION update_modified_column();

-- 3. Lucky draw: each draw, and its winners (a redrawn winner stays on the record with status 'redrawn').
CREATE TABLE IF NOT EXISTS organiser_draws (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id    uuid NOT NULL REFERENCES organizers (id) ON DELETE CASCADE,
  event_id        uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  prize_label     text NOT NULL CHECK (char_length(btrim(prize_label)) BETWEEN 1 AND 80),
  requested_count integer NOT NULL CHECK (requested_count BETWEEN 1 AND 100),
  ticket_type_id  uuid REFERENCES event_categories (id) ON DELETE SET NULL,
  checked_in_only boolean NOT NULL DEFAULT false,
  pool_size       integer NOT NULL CHECK (pool_size >= 0),
  draw_code       text NOT NULL,                       -- a short reference for the record, e.g. on a printed result
  created_by      uuid REFERENCES profiles (id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_organiser_draws_org ON organiser_draws (organizer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_organiser_draws_event ON organiser_draws (event_id, created_at DESC);
ALTER TABLE organiser_draws ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS organiser_draw_winners (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  draw_id            uuid NOT NULL REFERENCES organiser_draws (id) ON DELETE CASCADE,
  organizer_id       uuid NOT NULL REFERENCES organizers (id) ON DELETE CASCADE,
  event_id           uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  ticket_id          uuid REFERENCES tickets (id) ON DELETE SET NULL,
  participant_id     uuid REFERENCES participants (id) ON DELETE SET NULL,
  position           integer NOT NULL CHECK (position >= 1),
  status             text NOT NULL DEFAULT 'won' CHECK (status IN ('won', 'redrawn')),
  -- Snapshot so the record stays readable if the registration changes later.
  name               text NOT NULL,
  ticket_number      text,
  bib_number         text,
  replaces_winner_id uuid REFERENCES organiser_draw_winners (id) ON DELETE SET NULL,
  redraw_reason      text CHECK (char_length(redraw_reason) <= 200),
  redrawn_by         uuid REFERENCES profiles (id) ON DELETE SET NULL,
  redrawn_at         timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_draw_winners_draw ON organiser_draw_winners (draw_id, position);
ALTER TABLE organiser_draw_winners ENABLE ROW LEVEL SECURITY;

COMMIT;
