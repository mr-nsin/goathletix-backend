-- The icon shown in the browser tab on the organiser's public page. Additive and idempotent.
ALTER TABLE IF EXISTS public.organizers ADD COLUMN IF NOT EXISTS favicon_url text;
