-- GA-077 item 9: activities a participant submits for a virtual event. Run by hand in the Supabase SQL editor.
-- Idempotent and additive. RLS on with no public policy. Needs events_results (20261222000003) for approval.
BEGIN;

CREATE TABLE IF NOT EXISTS virtual_activities (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id       uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  ticket_id      uuid NOT NULL REFERENCES tickets (id) ON DELETE CASCADE,
  distance_m     integer NOT NULL CHECK (distance_m BETWEEN 100 AND 1000000),
  duration_ms    bigint NOT NULL CHECK (duration_ms BETWEEN 1000 AND 604800000),
  activity_date  date NOT NULL,
  proof_url      text NOT NULL CHECK (proof_url ~ '^https://' AND char_length(proof_url) <= 500),
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  review_note    text CHECK (review_note IS NULL OR char_length(review_note) <= 300),
  reviewed_by    uuid,
  reviewed_at    timestamptz,
  result_id      uuid,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_virtual_activities_event ON virtual_activities (event_id, created_at DESC);
-- One live submission per ticket: a rejected one may be sent again.
CREATE UNIQUE INDEX IF NOT EXISTS uq_virtual_activities_live
  ON virtual_activities (ticket_id) WHERE status <> 'rejected';
ALTER TABLE virtual_activities ENABLE ROW LEVEL SECURITY;

COMMIT;
