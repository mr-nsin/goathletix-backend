-- Image upload: two Storage buckets and the participant photo column.
--   event-media         public read: event photos and organiser logos.
--   participant-photos  private: read only through a short-lived link made by the server.
-- There are deliberately no write policies: only the backend (service role) writes, after it has checked who owns
-- the file. storage.objects already has row level security on.
-- Additive and safe to run again. NOT APPLIED: the owner runs it in the Supabase SQL editor.

BEGIN;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('event-media', 'event-media', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('participant-photos', 'participant-photos', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Public read of event media'
  ) THEN
    CREATE POLICY "Public read of event media" ON storage.objects
      FOR SELECT USING (bucket_id = 'event-media');
  END IF;
END
$$;

ALTER TABLE participants ADD COLUMN IF NOT EXISTS photo_path text;

COMMIT;
