-- GA-078 seller storefront editor: the blocks a store has arranged on its public page.
-- Additive and idempotent. No DROP TABLE, TRUNCATE or DELETE. Apply from the Supabase SQL editor.
-- NULL means the default layout. Written only by the backend (service role), after it has checked every field.

BEGIN;

ALTER TABLE IF EXISTS sellers ADD COLUMN IF NOT EXISTS storefront jsonb;

COMMIT;
