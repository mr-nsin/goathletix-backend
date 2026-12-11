-- 0033: registration extras, divisions, team rosters, cancellations and change requests (GA-071 Phase 2).
--
-- Builds on 0027 (orders, tickets, participants, registration_answers, create_registration, search_participants). Sport-neutral: nothing
-- here is specific to running. The mapping from the demo's `Participant` to the database is:
--   name, email, phone                 participants.full_name / email / phone
--   ticket (what they bought)          tickets.category_id            -> event_categories (the ticket type)
--   category ("Masters 40+", "Men's Doubles", "Under-14")
--                                      tickets.division_id            -> event_divisions (NEW, below)
--   team, teamSize                     tickets.team_name (0023) / tickets.team_size (NEW); roster -> ticket_roster_members (NEW)
--   bib (participant number)           tickets.bib_number (0022; unique per event; optional; free text so "A-014" and "7" both fit)
--   payment paid|pending|refunded|free orders.status + orders.total_inr (0021) and payments/refunds
--   amount, date                       tickets.price_inr, orders.placed_at
--   city                               participants.city (NEW)
--   source sample|manual|import        orders.source (NEW)
--   status confirmed|cancelled         tickets.status (0022) plus registration_cancellations (NEW)
--   cancelReason, refundNote           registration_cancellations.reason / refund_note
--   ChangeRequest                      registration_change_requests (NEW)
--
-- Known limitation, see the gap-analysis note: tickets_confirmed_needs_waiver (0023) refuses a confirmed ticket with no
-- waiver_accepted_at, so an organiser adding a participant by hand needs a recorded waiver consent (0036, method 'offline') or the
-- check has to be relaxed for source = 'manual'. Relaxing a CHECK means replacing it, which this migration set does not do.
-- create_registration (0027) is not changed here either: manual and bulk-import registration need it extended (orders.source,
-- payment_mode, status, division, team); that belongs to the events-api task that builds those endpoints.
--
-- Additive and idempotent. No DROP, TRUNCATE or DELETE statements.
-- Rollback hint (comments only):
--   -- DROP FUNCTION cancel_registration(uuid, text, uuid, text, integer, text, boolean), restore_registration(uuid, uuid),
--   --   decide_change_request(uuid, boolean, uuid, text);
--   -- DROP TABLE registration_change_requests, registration_cancellations, ticket_roster_members;
--   -- ALTER TABLE tickets DROP COLUMN division_id, DROP COLUMN team_size; DROP TABLE event_divisions;
--   -- ALTER TABLE participants DROP COLUMN city;
--   -- ALTER TABLE orders DROP COLUMN source, DROP COLUMN payment_mode, DROP COLUMN offline_note, DROP COLUMN created_by;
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
-- 1. orders: how the registration came in
-- ---------------------------------------------------------------------------
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS source       text NOT NULL DEFAULT 'online' CHECK (source IN ('online', 'manual', 'import', 'api')),
  ADD COLUMN IF NOT EXISTS payment_mode text CHECK (payment_mode IN ('online', 'cash', 'bank_transfer', 'upi_direct', 'complimentary')),
  ADD COLUMN IF NOT EXISTS offline_note text CHECK (char_length(offline_note) <= 500),   -- "paid cash at club, receipt 118"
  ADD COLUMN IF NOT EXISTS created_by   uuid REFERENCES profiles (id) ON DELETE SET NULL;  -- the organiser who added a manual or imported order

CREATE INDEX IF NOT EXISTS idx_orders_event_source ON orders (event_context_id, source) WHERE event_context_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 2. participants: city
-- ---------------------------------------------------------------------------
ALTER TABLE participants ADD COLUMN IF NOT EXISTS city text CHECK (char_length(city) <= 80);

-- ---------------------------------------------------------------------------
-- 3. event_divisions: the second dimension next to the ticket type (age group, gender, weight class, level, "Men's Doubles")
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS event_divisions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id   uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  name       text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  gender     text NOT NULL DEFAULT 'open' CHECK (gender IN ('open', 'female', 'male', 'mixed')),
  min_age    smallint CHECK (min_age BETWEEN 0 AND 120),
  max_age    smallint CHECK (max_age BETWEEN 0 AND 120),
  is_minor   boolean NOT NULL DEFAULT false,      -- entries here need a guardian waiver clause (replaces the demo's name-matching guess)
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, name),
  CHECK (min_age IS NULL OR max_age IS NULL OR max_age >= min_age)
);
CREATE INDEX IF NOT EXISTS idx_event_divisions_event ON event_divisions (event_id, sort_order);

CREATE OR REPLACE TRIGGER update_event_divisions_modtime
  BEFORE UPDATE ON event_divisions FOR EACH ROW EXECUTE FUNCTION update_modified_column();

ALTER TABLE event_divisions ENABLE ROW LEVEL SECURITY;
SELECT pg_temp.ga_policy('event_divisions', 'Divisions follow event visibility', 'SELECT',
  'EXISTS (SELECT 1 FROM events e WHERE e.id = event_divisions.event_id)', NULL);
SELECT pg_temp.ga_policy('event_divisions', 'Organiser admins manage divisions', 'ALL',
  'is_event_organizer_admin(event_id, auth.uid())', 'is_event_organizer_admin(event_id, auth.uid())');

-- ---------------------------------------------------------------------------
-- 4. tickets: division and team size
-- ---------------------------------------------------------------------------
ALTER TABLE tickets
  ADD COLUMN IF NOT EXISTS division_id uuid REFERENCES event_divisions (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS team_size   smallint CHECK (team_size BETWEEN 1 AND 50);

CREATE INDEX IF NOT EXISTS idx_tickets_event_division ON tickets (event_id, division_id) WHERE division_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tickets_event_team     ON tickets (event_id, lower(team_name)) WHERE team_name IS NOT NULL;

COMMENT ON COLUMN tickets.bib_number IS 'Optional participant number: a bib, chest, jersey or lane number. Free text, unique per event (tickets_bib_per_event).';

-- A ticket's division must belong to the ticket's event.
CREATE OR REPLACE FUNCTION guard_ticket_division()
RETURNS trigger AS $$
BEGIN
  IF NEW.division_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM event_divisions d WHERE d.id = NEW.division_id AND d.event_id = NEW.event_id) THEN
    RAISE EXCEPTION 'division does not belong to the ticket event' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

CREATE OR REPLACE TRIGGER guard_ticket_division_trg
  BEFORE INSERT OR UPDATE OF division_id, event_id ON tickets
  FOR EACH ROW EXECUTE FUNCTION guard_ticket_division();

-- ---------------------------------------------------------------------------
-- 5. ticket_roster_members: the players on a team or doubles entry (optional; individual events have none)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ticket_roster_members (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id     uuid NOT NULL REFERENCES tickets (id) ON DELETE CASCADE,
  full_name     text NOT NULL CHECK (char_length(btrim(full_name)) >= 2),
  role          text NOT NULL DEFAULT 'player' CHECK (role IN ('captain', 'player', 'substitute', 'coach', 'manager')),
  jersey_number text CHECK (char_length(jersey_number) <= 10),
  phone         text,
  birth_date    date CHECK (birth_date >= DATE '1900-01-01'),      -- personal data, and for under-18 players a minor's: organiser admins only
  sort_order    integer NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ticket_roster_ticket ON ticket_roster_members (ticket_id, sort_order);

CREATE OR REPLACE TRIGGER update_ticket_roster_members_modtime
  BEFORE UPDATE ON ticket_roster_members FOR EACH ROW EXECUTE FUNCTION update_modified_column();

ALTER TABLE ticket_roster_members ENABLE ROW LEVEL SECURITY;
SELECT pg_temp.ga_policy('ticket_roster_members', 'Roster is readable by the ticket holder and the organiser team', 'SELECT',
  'EXISTS (SELECT 1 FROM tickets t WHERE t.id = ticket_roster_members.ticket_id AND (t.buyer_id = auth.uid() OR t.attendee_user_id = auth.uid() OR is_event_organizer_admin(t.event_id, auth.uid()) OR is_event_staff(t.event_id, auth.uid())))', NULL);
-- Writes: backend only (service role), which validates team size against the ticket type.

-- ---------------------------------------------------------------------------
-- 6. registration_cancellations: who cancelled which entry, why, and what happened to the money
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS registration_cancellations (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id          uuid NOT NULL REFERENCES events (id)  ON DELETE RESTRICT,
  ticket_id         uuid NOT NULL REFERENCES tickets (id) ON DELETE RESTRICT,
  order_id          uuid NOT NULL REFERENCES orders (id)  ON DELETE RESTRICT,
  requested_by      text NOT NULL CHECK (requested_by IN ('participant', 'organizer', 'system')),
  requested_by_user uuid REFERENCES profiles (id) ON DELETE SET NULL,
  -- requested = a participant asked; approved = organiser said yes, money pending; completed = ticket cancelled and refund settled or not due;
  -- rejected = organiser said no; restored = an organiser cancellation was undone.
  status            text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'approved', 'rejected', 'completed', 'restored')),
  reason            text CHECK (char_length(reason) <= 500),
  refund_amount_inr integer NOT NULL DEFAULT 0 CHECK (refund_amount_inr >= 0),
  refund_status     text NOT NULL DEFAULT 'none' CHECK (refund_status IN ('none', 'pending', 'processed', 'failed', 'manual')),
  refund_id         uuid REFERENCES refunds (id) ON DELETE SET NULL,
  refund_note       text CHECK (char_length(refund_note) <= 500),
  decided_by        uuid REFERENCES profiles (id) ON DELETE SET NULL,
  decided_at        timestamptz,
  completed_at      timestamptz,
  restored_at       timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

-- A ticket has at most one live cancellation (requested, approved or completed).
CREATE UNIQUE INDEX IF NOT EXISTS registration_cancellations_one_live
  ON registration_cancellations (ticket_id) WHERE status IN ('requested', 'approved', 'completed');
CREATE INDEX IF NOT EXISTS idx_reg_cancellations_event_status ON registration_cancellations (event_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reg_cancellations_order        ON registration_cancellations (order_id);
CREATE INDEX IF NOT EXISTS idx_reg_cancellations_refund       ON registration_cancellations (refund_id) WHERE refund_id IS NOT NULL;

CREATE OR REPLACE TRIGGER update_registration_cancellations_modtime
  BEFORE UPDATE ON registration_cancellations FOR EACH ROW EXECUTE FUNCTION update_modified_column();

ALTER TABLE registration_cancellations ENABLE ROW LEVEL SECURITY;
SELECT pg_temp.ga_policy('registration_cancellations', 'Organiser admins and the ticket holder read cancellations', 'SELECT',
  'is_event_organizer_admin(event_id, auth.uid()) OR EXISTS (SELECT 1 FROM tickets t WHERE t.id = registration_cancellations.ticket_id AND (t.buyer_id = auth.uid() OR t.attendee_user_id = auth.uid()))', NULL);
-- A signed-in participant may ask to cancel their own entry; nothing more. Guests ask through the backend (OTP-checked).
SELECT pg_temp.ga_policy('registration_cancellations', 'Participants request cancellation of their own entry', 'INSERT',
  NULL,
  $c$requested_by = 'participant' AND status = 'requested' AND requested_by_user = auth.uid() AND refund_status = 'none' AND refund_amount_inr = 0
     AND EXISTS (SELECT 1 FROM tickets t WHERE t.id = registration_cancellations.ticket_id AND t.event_id = registration_cancellations.event_id
                 AND t.order_id = registration_cancellations.order_id AND (t.buyer_id = auth.uid() OR t.attendee_user_id = auth.uid()))$c$);
SELECT pg_temp.ga_policy('registration_cancellations', 'Organiser admins decide cancellations', 'UPDATE',
  'is_event_organizer_admin(event_id, auth.uid())', 'is_event_organizer_admin(event_id, auth.uid())');

-- cancel_registration: cancel one entry and record it, atomically. The backend decides the refund amount from the event's rules and
-- starts the provider refund; this function records the outcome and moves the ticket. Frees the seat through the 0022 count triggers.
--   p_by           'participant' | 'organizer' | 'system'
--   p_mark_refunded  true -> ticket status 'refunded', otherwise 'cancelled'
CREATE OR REPLACE FUNCTION cancel_registration(
  p_ticket uuid, p_by text, p_user uuid, p_reason text, p_refund_inr integer, p_refund_note text, p_mark_refunded boolean
) RETURNS uuid
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  t   tickets%ROWTYPE;
  v   uuid;
BEGIN
  SELECT * INTO t FROM tickets WHERE id = p_ticket FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'TICKET_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  IF t.status NOT IN ('reserved', 'confirmed', 'checked_in') THEN
    RAISE EXCEPTION 'TICKET_NOT_CANCELLABLE:%', t.status USING ERRCODE = 'P0001';
  END IF;

  UPDATE tickets SET status = CASE WHEN p_mark_refunded THEN 'refunded'::ticket_status ELSE 'cancelled'::ticket_status END WHERE id = t.id;

  -- Reuse the pending request when a participant asked first; otherwise record a fresh row.
  UPDATE registration_cancellations
     SET status = 'completed', reason = coalesce(nullif(btrim(p_reason), ''), reason),
         refund_amount_inr = greatest(coalesce(p_refund_inr, 0), 0),
         refund_status = CASE WHEN coalesce(p_refund_inr, 0) = 0 THEN 'none' WHEN p_mark_refunded THEN 'manual' ELSE 'pending' END,
         refund_note = nullif(btrim(p_refund_note), ''), decided_by = p_user, decided_at = now(), completed_at = now()
   WHERE ticket_id = t.id AND status IN ('requested', 'approved')
   RETURNING id INTO v;

  IF v IS NULL THEN
    INSERT INTO registration_cancellations (event_id, ticket_id, order_id, requested_by, requested_by_user, status, reason,
                                            refund_amount_inr, refund_status, refund_note, decided_by, decided_at, completed_at)
    VALUES (t.event_id, t.id, t.order_id, coalesce(p_by, 'organizer'), p_user, 'completed', nullif(btrim(p_reason), ''),
            greatest(coalesce(p_refund_inr, 0), 0),
            CASE WHEN coalesce(p_refund_inr, 0) = 0 THEN 'none' WHEN p_mark_refunded THEN 'manual' ELSE 'pending' END,
            nullif(btrim(p_refund_note), ''), p_user, now(), now())
    RETURNING id INTO v;
  END IF;
  RETURN v;
END;
$$;

-- restore_registration: undo an organiser cancellation. The capacity trigger (0022) refuses it if the seat has been taken meanwhile.
CREATE OR REPLACE FUNCTION restore_registration(p_ticket uuid, p_user uuid)
RETURNS uuid
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v uuid;
BEGIN
  SELECT id INTO v FROM registration_cancellations WHERE ticket_id = p_ticket AND status = 'completed' FOR UPDATE;
  IF v IS NULL THEN RAISE EXCEPTION 'NOTHING_TO_RESTORE' USING ERRCODE = 'P0001'; END IF;
  UPDATE tickets SET status = 'confirmed' WHERE id = p_ticket AND status IN ('cancelled', 'refunded');
  UPDATE registration_cancellations SET status = 'restored', restored_at = now(), decided_by = p_user WHERE id = v;
  RETURN v;
END;
$$;

REVOKE ALL ON FUNCTION cancel_registration(uuid, text, uuid, text, integer, text, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION restore_registration(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION cancel_registration(uuid, text, uuid, text, integer, text, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION restore_registration(uuid, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 7. registration_change_requests: a participant asks to change their entry, the organiser decides
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS registration_change_requests (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id           uuid NOT NULL REFERENCES events (id)       ON DELETE CASCADE,
  ticket_id          uuid NOT NULL REFERENCES tickets (id)      ON DELETE CASCADE,
  participant_id     uuid NOT NULL REFERENCES participants (id) ON DELETE CASCADE,
  -- The demo's kinds map as: name -> name, ticket -> ticket_type, category -> division, team -> team.
  kind               text NOT NULL CHECK (kind IN ('name', 'ticket_type', 'division', 'team', 'details')),
  from_value         text,
  to_value           text NOT NULL CHECK (char_length(btrim(to_value)) >= 1),
  to_category_id     uuid REFERENCES event_categories (id) ON DELETE SET NULL,   -- kind = ticket_type
  to_division_id     uuid REFERENCES event_divisions (id)  ON DELETE SET NULL,   -- kind = division
  note               text CHECK (char_length(note) <= 500),
  status             text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'withdrawn')),
  requested_by_user  uuid REFERENCES profiles (id) ON DELETE SET NULL,
  requested_by_email text,
  decided_by         uuid REFERENCES profiles (id) ON DELETE SET NULL,
  decided_at         timestamptz,
  decision_note      text CHECK (char_length(decision_note) <= 500),
  applied_at         timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_reg_change_requests_event_status ON registration_change_requests (event_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reg_change_requests_ticket       ON registration_change_requests (ticket_id);
CREATE INDEX IF NOT EXISTS idx_reg_change_requests_participant  ON registration_change_requests (participant_id);

CREATE OR REPLACE TRIGGER update_registration_change_requests_modtime
  BEFORE UPDATE ON registration_change_requests FOR EACH ROW EXECUTE FUNCTION update_modified_column();

ALTER TABLE registration_change_requests ENABLE ROW LEVEL SECURITY;
SELECT pg_temp.ga_policy('registration_change_requests', 'Organiser admins and the participant read change requests', 'SELECT',
  'is_event_organizer_admin(event_id, auth.uid()) OR EXISTS (SELECT 1 FROM tickets t WHERE t.id = registration_change_requests.ticket_id AND (t.buyer_id = auth.uid() OR t.attendee_user_id = auth.uid()))', NULL);
SELECT pg_temp.ga_policy('registration_change_requests', 'Participants ask for a change to their own entry', 'INSERT',
  NULL,
  $c$status = 'pending' AND requested_by_user = auth.uid() AND decided_by IS NULL AND applied_at IS NULL
     AND EXISTS (SELECT 1 FROM tickets t WHERE t.id = registration_change_requests.ticket_id AND t.event_id = registration_change_requests.event_id
                 AND t.participant_id = registration_change_requests.participant_id AND (t.buyer_id = auth.uid() OR t.attendee_user_id = auth.uid()))$c$);
SELECT pg_temp.ga_policy('registration_change_requests', 'Organiser admins decide change requests', 'UPDATE',
  'is_event_organizer_admin(event_id, auth.uid())', 'is_event_organizer_admin(event_id, auth.uid())');

-- decide_change_request: record the decision and, when approved, apply it to the entry in the same transaction.
-- Raises CHANGE_NOT_PENDING, CHANGE_TARGET_MISSING. A ticket-type change goes through the 0022 capacity trigger, so a full ticket type refuses it.
CREATE OR REPLACE FUNCTION decide_change_request(p_request uuid, p_approve boolean, p_user uuid, p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  r registration_change_requests%ROWTYPE;
BEGIN
  SELECT * INTO r FROM registration_change_requests WHERE id = p_request FOR UPDATE;
  IF NOT FOUND OR r.status <> 'pending' THEN RAISE EXCEPTION 'CHANGE_NOT_PENDING' USING ERRCODE = 'P0001'; END IF;

  IF p_approve THEN
    IF r.kind = 'name' THEN
      UPDATE participants SET full_name = btrim(r.to_value) WHERE id = r.participant_id;
    ELSIF r.kind = 'ticket_type' THEN
      IF r.to_category_id IS NULL THEN RAISE EXCEPTION 'CHANGE_TARGET_MISSING' USING ERRCODE = 'P0001'; END IF;
      UPDATE tickets SET category_id = r.to_category_id WHERE id = r.ticket_id AND event_id = r.event_id;
    ELSIF r.kind = 'division' THEN
      IF r.to_division_id IS NULL THEN RAISE EXCEPTION 'CHANGE_TARGET_MISSING' USING ERRCODE = 'P0001'; END IF;
      UPDATE tickets SET division_id = r.to_division_id WHERE id = r.ticket_id AND event_id = r.event_id;
    ELSIF r.kind = 'team' THEN
      UPDATE tickets SET team_name = btrim(r.to_value) WHERE id = r.ticket_id AND event_id = r.event_id;
    END IF;
    -- kind = 'details' is a free-text request the organiser handles by hand: approving records the decision only.
  END IF;

  UPDATE registration_change_requests
     SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
         decided_by = p_user, decided_at = now(), decision_note = nullif(btrim(p_note), ''),
         applied_at = CASE WHEN p_approve AND kind <> 'details' THEN now() END
   WHERE id = r.id;

  RETURN jsonb_build_object('id', r.id, 'status', CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END, 'kind', r.kind);
END;
$$;

REVOKE ALL ON FUNCTION decide_change_request(uuid, boolean, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION decide_change_request(uuid, boolean, uuid, text) TO service_role;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261211000033', 'registration_extras_changes_cancellations') ON CONFLICT DO NOTHING;

COMMIT;
