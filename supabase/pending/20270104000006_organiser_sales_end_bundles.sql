-- An exact end of online ticket sales for an event, and add-on bundles (the items a bundle contains).
-- Additive and idempotent.
ALTER TABLE IF EXISTS public.event_settings ADD COLUMN IF NOT EXISTS sales_end_at timestamptz;
ALTER TABLE IF EXISTS public.event_fee_items ADD COLUMN IF NOT EXISTS bundle_items text[];
