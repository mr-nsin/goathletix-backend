-- Event-day robustness (GA-071 WP6, F-18/F-37): one atomic, idempotent mark.
-- Adds a client mark id to the event-day log and the SQL function mark_event_day(), which does INSERT ... ON CONFLICT on
-- event_day_marks (unique ticket_id,item) so two devices scanning the same kit at the same moment get exactly one 'ok' and one 'already',
-- and a retried request with the same client mark id returns the first answer instead of counting twice.
-- Depends on 20261216000002_event_day_marks.sql. Additive and idempotent, no DROP/TRUNCATE/DELETE.
-- NOT APPLIED. Apply from the Supabase dashboard SQL editor. Until then the API uses an atomic code fallback (conditional statements)
-- and logs once that the function is missing; only retry-replay of an already-answered 'ok' is lost in that mode.
-- Rollback hint (comments only): -- DROP FUNCTION mark_event_day(uuid, uuid, text, text, uuid, uuid, text, text, timestamptz);

BEGIN;

ALTER TABLE IF EXISTS event_day_log ADD COLUMN IF NOT EXISTS client_mark_id uuid;
ALTER TABLE IF EXISTS event_day_log ADD COLUMN IF NOT EXISTS verdict text;

-- One log row per client mark id per event: the replay anchor.
CREATE UNIQUE INDEX IF NOT EXISTS uq_event_day_log_client_mark
  ON event_day_log (event_id, client_mark_id) WHERE client_mark_id IS NOT NULL;

-- Returns {verdict: 'ok'|'already', replay: bool, mark: {ticket_id,item,state,at,by_user}|null}.
-- p_action is 'done' or 'undo'. The caller (service role) has already checked organiser, event, ticket and payment status.
CREATE OR REPLACE FUNCTION mark_event_day(
  p_event_id       uuid,
  p_ticket_id      uuid,
  p_item           text,
  p_action         text,
  p_user           uuid,
  p_client_mark_id uuid,
  p_note           text,
  p_device_id      text,
  p_at             timestamptz
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row     event_day_marks%ROWTYPE;
  v_changed boolean := false;
BEGIN
  IF p_action NOT IN ('done', 'undo') THEN
    RAISE EXCEPTION 'unsupported action %', p_action USING ERRCODE = '22023';
  END IF;

  IF p_client_mark_id IS NOT NULL THEN
    -- Serialise retries of the same client mark so a replay always sees the first attempt's log row.
    PERFORM pg_advisory_xact_lock(hashtextextended(p_client_mark_id::text, 0));
    IF EXISTS (SELECT 1 FROM event_day_log WHERE event_id = p_event_id AND client_mark_id = p_client_mark_id) THEN
      SELECT * INTO v_row FROM event_day_marks WHERE ticket_id = p_ticket_id AND item = p_item;
      RETURN jsonb_build_object('verdict', 'ok', 'replay', true, 'mark',
        CASE WHEN v_row.ticket_id IS NULL THEN NULL ELSE jsonb_build_object(
          'ticket_id', v_row.ticket_id, 'item', v_row.item, 'state', v_row.state, 'at', v_row.at, 'by_user', v_row.by_user) END);
    END IF;
  END IF;

  IF p_action = 'done' THEN
    INSERT INTO event_day_marks AS m (event_id, ticket_id, item, state, at, by_user)
    VALUES (p_event_id, p_ticket_id, p_item, 'done', p_at, p_user)
    ON CONFLICT (ticket_id, item) DO UPDATE
      SET state = 'done', at = EXCLUDED.at, by_user = EXCLUDED.by_user
      WHERE m.state <> 'done'
    RETURNING * INTO v_row;
    v_changed := FOUND;
  ELSE
    UPDATE event_day_marks
       SET state = 'undone', at = p_at, by_user = p_user
     WHERE ticket_id = p_ticket_id AND item = p_item AND state = 'done'
    RETURNING * INTO v_row;
    v_changed := FOUND;
  END IF;

  IF v_changed THEN
    INSERT INTO event_day_log (event_id, ticket_id, item, action, note, device_id, by_user, at, client_mark_id, verdict)
    VALUES (p_event_id, p_ticket_id, p_item, p_action, left(p_note, 200), left(p_device_id, 64), p_user, p_at, p_client_mark_id, 'ok');
    RETURN jsonb_build_object('verdict', 'ok', 'replay', false, 'mark', jsonb_build_object(
      'ticket_id', v_row.ticket_id, 'item', v_row.item, 'state', v_row.state, 'at', v_row.at, 'by_user', v_row.by_user));
  END IF;

  -- Nothing changed: somebody got there first. Report what is stored.
  SELECT * INTO v_row FROM event_day_marks WHERE ticket_id = p_ticket_id AND item = p_item;
  RETURN jsonb_build_object('verdict', 'already', 'replay', false, 'mark',
    CASE WHEN v_row.ticket_id IS NULL THEN NULL ELSE jsonb_build_object(
      'ticket_id', v_row.ticket_id, 'item', v_row.item, 'state', v_row.state, 'at', v_row.at, 'by_user', v_row.by_user) END);
END;
$$;

REVOKE ALL ON FUNCTION mark_event_day(uuid, uuid, text, text, uuid, uuid, text, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION mark_event_day(uuid, uuid, text, text, uuid, uuid, text, text, timestamptz) TO service_role;

-- Keyset paging of the event-day people list (ordered by id within one event).
CREATE INDEX IF NOT EXISTS idx_tickets_event_id_id ON tickets (event_id, id);

COMMIT;
