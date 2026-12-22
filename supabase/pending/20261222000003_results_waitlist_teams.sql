-- WP11: competitions module tables — results, waitlist, team-member roster.
-- NOT applied. Run by hand in the Supabase SQL editor. Idempotent and additive: safe to run twice.
-- The backend uses the service-role key, so every new table has RLS enabled and NO public policies on
-- purpose. Code degrades: endpoints answer 503 "not set up yet" while this has not been run.
--
-- Rollback notes (manual, not run here): drop the three tables and their indexes.

BEGIN;

-- 1. Results per event, uploaded by the organiser from a CSV. Match-on-bib first (events_results.bib
--    unique per event when not null); otherwise match by attendee_name to a confirmed ticket.
CREATE TABLE IF NOT EXISTS events_results (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id        uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  ticket_id       uuid REFERENCES tickets (id) ON DELETE SET NULL,
  bib             text CHECK (bib IS NULL OR char_length(bib) BETWEEN 1 AND 20),
  attendee_name   text NOT NULL CHECK (char_length(btrim(attendee_name)) BETWEEN 1 AND 160),
  category        text CHECK (category IS NULL OR char_length(category) <= 120),
  division_id     uuid,
  finish_time_ms  bigint CHECK (finish_time_ms IS NULL OR finish_time_ms >= 0),
  status          text NOT NULL DEFAULT 'finished'
                    CHECK (status IN ('finished', 'dnf', 'dns', 'dsq')),
  rank            integer CHECK (rank IS NULL OR rank > 0),
  uploaded_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_events_results_event ON events_results (event_id, uploaded_at DESC);
CREATE INDEX IF NOT EXISTS idx_events_results_category ON events_results (event_id, category);
CREATE INDEX IF NOT EXISTS idx_events_results_division ON events_results (event_id, division_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_events_results_event_bib
  ON events_results (event_id, bib) WHERE bib IS NOT NULL;
ALTER TABLE events_results ENABLE ROW LEVEL SECURITY;

-- 2. Waitlist. Idempotent per email within an event while status='waiting': one standing seat ask per email.
CREATE TABLE IF NOT EXISTS events_waitlist (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id        uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  attendee_name   text NOT NULL CHECK (char_length(btrim(attendee_name)) BETWEEN 1 AND 160),
  email           text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 160),
  phone           text CHECK (phone IS NULL OR char_length(phone) <= 32),
  ticket_type_id  uuid NOT NULL REFERENCES event_categories (id) ON DELETE CASCADE,
  requested_at    timestamptz NOT NULL DEFAULT now(),
  status          text NOT NULL DEFAULT 'waiting'
                    CHECK (status IN ('waiting', 'promoted', 'cancelled', 'expired')),
  promoted_at     timestamptz
);
CREATE INDEX IF NOT EXISTS idx_events_waitlist_event ON events_waitlist (event_id, requested_at);
CREATE INDEX IF NOT EXISTS idx_events_waitlist_type ON events_waitlist (ticket_type_id, status, requested_at);
CREATE UNIQUE INDEX IF NOT EXISTS uq_events_waitlist_waiting_email
  ON events_waitlist (event_id, lower(email)) WHERE status = 'waiting';
ALTER TABLE events_waitlist ENABLE ROW LEVEL SECURITY;

-- Magic-link invites issued when an organiser promotes a waitlist entry. The link URL is built on the
-- frontend from the returned token; the organiser copies it to the person. No email is sent from here.
CREATE TABLE IF NOT EXISTS events_waitlist_invites (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  waitlist_id   uuid NOT NULL REFERENCES events_waitlist (id) ON DELETE CASCADE,
  event_id      uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  token         text NOT NULL UNIQUE CHECK (char_length(token) BETWEEN 32 AND 80),
  expires_at    timestamptz NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_events_waitlist_invites_event ON events_waitlist_invites (event_id);
ALTER TABLE events_waitlist_invites ENABLE ROW LEVEL SECURITY;

-- 3. Team-member roster. WP9 added tickets.team_name and tickets.team_size on the captain's ticket;
--    this holds the roster that goes with it. One row per member; unique by name within the ticket.
CREATE TABLE IF NOT EXISTS team_members (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id      uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  ticket_id     uuid NOT NULL REFERENCES tickets (id) ON DELETE CASCADE,
  member_name   text NOT NULL CHECK (char_length(btrim(member_name)) BETWEEN 1 AND 120),
  age           integer CHECK (age IS NULL OR (age >= 0 AND age <= 120)),
  gender        text CHECK (gender IS NULL OR char_length(gender) <= 20),
  bib           text CHECK (bib IS NULL OR char_length(bib) <= 20),
  position      text CHECK (position IS NULL OR char_length(position) <= 80),
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ticket_id, member_name)
);
CREATE INDEX IF NOT EXISTS idx_team_members_event ON team_members (event_id);
CREATE INDEX IF NOT EXISTS idx_team_members_ticket ON team_members (ticket_id);
ALTER TABLE team_members ENABLE ROW LEVEL SECURITY;

COMMIT;
