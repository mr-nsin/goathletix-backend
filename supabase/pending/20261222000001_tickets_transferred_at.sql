-- GA-071: organiser-initiated ticket transfer
-- Adds an optional column so the transfer audit timestamp is a first-class field.
-- Idempotent and additive. Safe to run multiple times.

BEGIN;

ALTER TABLE IF EXISTS public.tickets
  ADD COLUMN IF NOT EXISTS transferred_at timestamptz;

COMMIT;
