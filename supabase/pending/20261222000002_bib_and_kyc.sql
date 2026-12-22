-- 0002 of 2026-12-22: bib assignment as one SQL function, and a new KYC status 'needs_more_info'.
--
-- Safe to re-run. Creates/replaces a function; alters only existing CHECK constraints we own.
-- This file is additive. It never DROPs a table or TRUNCATEs data.

-- 1. KYC: let organizer_private.kyc_status carry 'needs_more_info'.
-- The constraint name is Postgres-generated (migration 20261001000022). Find and recreate it.
DO $mig$
DECLARE
  cname text;
BEGIN
  SELECT conname INTO cname
    FROM pg_constraint
   WHERE conrelid = 'public.organizer_private'::regclass
     AND contype  = 'c'
     AND pg_get_constraintdef(oid) ILIKE '%kyc_status%';
  IF cname IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.organizer_private DROP CONSTRAINT %I', cname);
  END IF;
  ALTER TABLE public.organizer_private
    ADD CONSTRAINT organizer_private_kyc_status_check
    CHECK (kyc_status IN ('not_started', 'submitted', 'verified', 'rejected', 'needs_more_info'));
END
$mig$;

-- Optional: carry the fields the reviewer is asking the organiser to redo, plus the note.
ALTER TABLE public.organizer_private
  ADD COLUMN IF NOT EXISTS kyc_requested_fields jsonb;

-- 2. Bib assignment as one SQL function.
-- Walks the saved or passed number scheme (prefix, padding, per-division reserved blocks)
-- and assigns bib numbers to confirmed tickets without a bib, in registration order.
-- Returns { assigned: [{ticketId, bib}], unplaced: [{ticketId, reason}] }.
-- Idempotent: a ticket that already carries a bib is not touched, and the unique index
-- tickets_bib_per_event turns a race into an unplaced entry rather than a crash.
CREATE OR REPLACE FUNCTION public.assign_bibs(
  p_event_id       uuid,
  p_start_number   int   DEFAULT NULL,
  p_division_id    uuid  DEFAULT NULL,
  p_scheme         jsonb DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
AS $fn$
DECLARE
  v_scheme   jsonb := p_scheme;
  v_prefix   text  := '';
  v_pad      int   := 0;
  v_start    int   := COALESCE(p_start_number, 1);
  v_ranges   jsonb := '[]'::jsonb;
  v_assigned jsonb := '[]'::jsonb;
  v_unplaced jsonb := '[]'::jsonb;
  v_general  int;
  r          record;
  v_bib      text;
  v_n        int;
  v_block    jsonb;
  v_block_end int;
BEGIN
  IF v_scheme IS NULL AND p_start_number IS NULL THEN
    SELECT jsonb_build_object(
             'prefix',       prefix,
             'pad_digits',   pad_digits,
             'start_number', start_number,
             'ranges',       ranges,
             'enabled',      enabled
           )
      INTO v_scheme
      FROM public.event_number_schemes
     WHERE event_id = p_event_id;
    IF v_scheme IS NULL OR COALESCE((v_scheme->>'enabled')::boolean, false) IS NOT TRUE THEN
      RETURN jsonb_build_object('assigned', '[]'::jsonb, 'unplaced', '[]'::jsonb);
    END IF;
  END IF;

  IF v_scheme IS NOT NULL THEN
    v_prefix := COALESCE(v_scheme->>'prefix', '');
    v_pad    := COALESCE((v_scheme->>'pad_digits')::int, 0);
    v_start  := COALESCE((v_scheme->>'start_number')::int, v_start);
    v_ranges := COALESCE(v_scheme->'ranges', '[]'::jsonb);
  END IF;
  v_general := v_start;

  FOR r IN
    SELECT t.id, t.division_id
      FROM public.tickets t
     WHERE t.event_id    = p_event_id
       AND t.bib_number  IS NULL
       AND t.status      IN ('confirmed', 'checked_in')
       AND (p_division_id IS NULL OR t.division_id = p_division_id)
     ORDER BY t.created_at, t.id
     FOR UPDATE OF t
  LOOP
    v_bib   := NULL;
    v_block := NULL;

    IF r.division_id IS NOT NULL THEN
      SELECT value INTO v_block
        FROM jsonb_array_elements(v_ranges) value
       WHERE value->>'division_id' = r.division_id::text
       LIMIT 1;
    END IF;

    IF v_block IS NOT NULL THEN
      v_n := (v_block->>'start')::int;
      v_block_end := (v_block->>'end')::int;
      LOOP
        EXIT WHEN v_n > v_block_end;
        EXIT WHEN NOT EXISTS (
          SELECT 1 FROM public.tickets
           WHERE event_id   = p_event_id
             AND bib_number = v_prefix || lpad(v_n::text, v_pad, '0')
        );
        v_n := v_n + 1;
      END LOOP;
      IF v_n <= v_block_end THEN
        v_bib := v_prefix || lpad(v_n::text, v_pad, '0');
      ELSE
        v_unplaced := v_unplaced || jsonb_build_array(
          jsonb_build_object('ticketId', r.id, 'reason', 'Division block is full')
        );
        CONTINUE;
      END IF;
    ELSE
      v_n := v_general;
      LOOP
        EXIT WHEN NOT EXISTS (
          SELECT 1 FROM jsonb_array_elements(v_ranges) b
           WHERE v_n >= (b->>'start')::int AND v_n <= (b->>'end')::int
        ) AND NOT EXISTS (
          SELECT 1 FROM public.tickets
           WHERE event_id   = p_event_id
             AND bib_number = v_prefix || lpad(v_n::text, v_pad, '0')
        );
        v_n := v_n + 1;
      END LOOP;
      v_bib := v_prefix || lpad(v_n::text, v_pad, '0');
      v_general := v_n + 1;
    END IF;

    BEGIN
      UPDATE public.tickets
         SET bib_number = v_bib
       WHERE id = r.id AND bib_number IS NULL;
      v_assigned := v_assigned || jsonb_build_array(
        jsonb_build_object('ticketId', r.id, 'bib', v_bib)
      );
    EXCEPTION WHEN unique_violation THEN
      v_unplaced := v_unplaced || jsonb_build_array(
        jsonb_build_object('ticketId', r.id, 'reason', 'Bib already taken')
      );
    END;
  END LOOP;

  RETURN jsonb_build_object('assigned', v_assigned, 'unplaced', v_unplaced);
END;
$fn$;

GRANT EXECUTE ON FUNCTION public.assign_bibs(uuid, int, uuid, jsonb) TO authenticated, service_role;
