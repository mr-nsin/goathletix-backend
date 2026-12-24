-- Organiser public page (GA-076 item 4): tagline, public contact and gallery image links.
-- NOT APPLIED. Run from the Supabase dashboard SQL editor. Additive and idempotent. No DROP, no TRUNCATE.
-- organizers is publicly readable (RLS "Public can read organizers"), so these columns hold ONLY what the organiser chose to publish.

BEGIN;

ALTER TABLE IF EXISTS public.organizers
  ADD COLUMN IF NOT EXISTS tagline      text  CHECK (tagline IS NULL OR char_length(tagline) <= 140),
  ADD COLUMN IF NOT EXISTS public_email text  CHECK (public_email IS NULL OR char_length(public_email) <= 160),
  ADD COLUMN IF NOT EXISTS public_phone text  CHECK (public_phone IS NULL OR char_length(public_phone) <= 20),
  ADD COLUMN IF NOT EXISTS gallery_urls jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(gallery_urls) = 'array' AND octet_length(gallery_urls::text) <= 5000);

COMMIT;
