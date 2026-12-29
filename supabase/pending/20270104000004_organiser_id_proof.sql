-- ID proof at registration: an event switch, a private bucket and the file path on the participant.
-- Additive and idempotent. No write policies: only the backend (service role) writes and reads.
ALTER TABLE IF EXISTS public.event_settings ADD COLUMN IF NOT EXISTS require_id_proof boolean NOT NULL DEFAULT false;
ALTER TABLE IF EXISTS public.participants ADD COLUMN IF NOT EXISTS id_proof_path text;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('participant-documents', 'participant-documents', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
ON CONFLICT (id) DO NOTHING;
