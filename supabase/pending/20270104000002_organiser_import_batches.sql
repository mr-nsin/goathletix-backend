-- Upload history for participant imports, so one upload can be undone. Additive and idempotent.
CREATE TABLE IF NOT EXISTS public.participant_import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id uuid NOT NULL REFERENCES public.organizers(id) ON DELETE CASCADE,
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  source text NOT NULL DEFAULT 'other',
  file_name text,
  row_count integer NOT NULL DEFAULT 0,
  created_count integer NOT NULL DEFAULT 0,
  error_count integer NOT NULL DEFAULT 0,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  rolled_back_at timestamptz,
  rolled_back_by uuid,
  rolled_back_count integer
);
CREATE INDEX IF NOT EXISTS idx_participant_import_batches_event ON public.participant_import_batches (event_id, created_at DESC);
ALTER TABLE public.participant_import_batches ENABLE ROW LEVEL SECURITY;

ALTER TABLE IF EXISTS public.tickets ADD COLUMN IF NOT EXISTS import_batch_id uuid REFERENCES public.participant_import_batches(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_tickets_import_batch ON public.tickets (import_batch_id) WHERE import_batch_id IS NOT NULL;
