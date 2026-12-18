-- GA-071 WP10: dual control for PAN reveal.
-- NOT APPLIED. Apply from the Supabase dashboard SQL editor. Additive and idempotent: no DROP, DELETE or TRUNCATE.
-- Until it is applied the API still works: a staff PAN reveal falls back to the old single-staff behaviour and logs a warning,
-- and the request / approve endpoints answer 503 with a plain message.
-- Rollback hint (comments only): -- DROP TABLE kyc_pan_reveal_requests;

BEGIN;

CREATE TABLE IF NOT EXISTS kyc_pan_reveal_requests (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id uuid NOT NULL REFERENCES organizers (id) ON DELETE CASCADE,
  requested_by uuid NOT NULL,
  reason       text NOT NULL CHECK (reason IN ('kyc_review', 'gst_invoice', 'payout', 'support')),
  note         text CHECK (note IS NULL OR char_length(note) <= 500),
  approved_by  uuid,
  approved_at  timestamptz,
  consumed_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  -- The approver must be a different person than the requester.
  CONSTRAINT kyc_pan_reveal_two_people CHECK (approved_by IS NULL OR approved_by <> requested_by),
  CONSTRAINT kyc_pan_reveal_approval_pair CHECK ((approved_by IS NULL) = (approved_at IS NULL))
);

CREATE INDEX IF NOT EXISTS idx_kyc_pan_reveal_org ON kyc_pan_reveal_requests (organizer_id, created_at DESC);

-- Service role only: RLS on, no policies, anon and authenticated have no table privileges.
ALTER TABLE kyc_pan_reveal_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE kyc_pan_reveal_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE kyc_pan_reveal_requests TO service_role;

COMMIT;
