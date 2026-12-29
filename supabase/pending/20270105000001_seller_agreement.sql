-- GA-078 seller agreement acceptance: which version a store accepted, when and by whom.
-- Additive and idempotent. No DROP TABLE, TRUNCATE or DELETE. Apply from the Supabase SQL editor.
-- Needed only once SELLER_AGREEMENT_VERSION and SELLER_AGREEMENT_URL are set on the backend.

BEGIN;

CREATE TABLE IF NOT EXISTS seller_agreement_acceptances (
  seller_id   uuid NOT NULL REFERENCES sellers (id) ON DELETE CASCADE,
  version     text NOT NULL CHECK (char_length(version) BETWEEN 1 AND 40),
  accepted_by uuid NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (seller_id, version)
);

ALTER TABLE seller_agreement_acceptances ENABLE ROW LEVEL SECURITY;
-- No policies on purpose: only the backend (service role) reads or writes it.

COMMIT;
