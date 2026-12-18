-- GA-071 WP5: roles, invitations, event-scoped check-in, bank change cooldown.
-- NOT APPLIED. Apply from the Supabase dashboard SQL editor. Additive and idempotent: no DROP, DELETE or TRUNCATE.
-- Until it is applied the API still works: finance/check_in/viewer roles answer 503 with a plain message, invitations answer 503,
-- check-in is not limited to chosen events, and the bank cooldown is not recorded (a warning is logged once for each).
-- Rollback hint (comments only): -- DROP TABLE organizer_invitations; ALTER TABLE organizer_members DROP COLUMN event_ids;
--                                -- ALTER TABLE organizer_bank_accounts DROP COLUMN changed_at;  (enum values cannot be removed)

-- 1. Team roles. organizer_members.role is club_role (owner | admin | member, migration 0008).
--    member keeps working and behaves as viewer. New values are added outside any explicit transaction.
ALTER TYPE club_role ADD VALUE IF NOT EXISTS 'finance';
ALTER TYPE club_role ADD VALUE IF NOT EXISTS 'check_in';
ALTER TYPE club_role ADD VALUE IF NOT EXISTS 'viewer';

BEGIN;

-- 2. A check_in member can be limited to some events. NULL or empty means every event.
ALTER TABLE IF EXISTS organizer_members
  ADD COLUMN IF NOT EXISTS event_ids uuid[];

-- 3. Invitation links. Only the SHA-256 of the token is stored; the token is shown once to the owner who made it.
CREATE TABLE IF NOT EXISTS organizer_invitations (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id uuid NOT NULL REFERENCES organizers (id) ON DELETE CASCADE,
  email        text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254 AND email = lower(email)),
  role         club_role NOT NULL,
  event_ids    uuid[],
  token_hash   text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  invited_by   uuid REFERENCES profiles (id) ON DELETE SET NULL,
  expires_at   timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  accepted_at  timestamptz,
  revoked_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_organizer_invitations_org ON organizer_invitations (organizer_id, created_at DESC);
-- One live invitation per address and organiser.
CREATE UNIQUE INDEX IF NOT EXISTS organizer_invitations_one_live
  ON organizer_invitations (organizer_id, email) WHERE accepted_at IS NULL AND revoked_at IS NULL;

-- Service role only: RLS on, no policies, anon and authenticated have no table privileges.
ALTER TABLE organizer_invitations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON organizer_invitations FROM anon, authenticated;

-- 4. Bank account changes: when the account last changed. Payouts wait 24 hours after this.
ALTER TABLE IF EXISTS organizer_bank_accounts
  ADD COLUMN IF NOT EXISTS changed_at timestamptz;

-- Existing accounts count as changed when they were created, so none starts in a cooldown.
UPDATE organizer_bank_accounts SET changed_at = created_at WHERE changed_at IS NULL;

COMMIT;
