  -- GA-078 storefront videos: a public bucket for short clips a seller shows on their store page.
  -- Additive and idempotent. No DROP TABLE, TRUNCATE or DELETE. Apply from the Supabase SQL editor.
  -- Only the backend (service role) writes to it; 25 MB per file, MP4 or WebM.
  
  BEGIN;
  
  INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  VALUES ('store-media', 'store-media', true, 26214400, ARRAY['video/mp4', 'video/webm'])
  ON CONFLICT (id) DO NOTHING;
  
  DO $$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'store_media_public_read') THEN
      CREATE POLICY store_media_public_read ON storage.objects FOR SELECT USING (bucket_id = 'store-media');
    END IF;
  END $$;
  
  COMMIT;
