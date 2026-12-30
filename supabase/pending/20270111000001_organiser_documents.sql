-- Verification documents an organiser uploads (PAN card, ID proof and so on): the private bucket the files go in.
-- The rows go in organizer_kyc_documents, which already exists (migration 20261203000028). Read only by the server:
-- the owner and platform staff get a short-lived link. Additive and safe to run again.
-- There are deliberately no storage policies: only the backend (service role) writes and reads.
-- NOT APPLIED: run in the Supabase SQL editor.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('organiser-documents', 'organiser-documents', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
ON CONFLICT (id) DO NOTHING;
