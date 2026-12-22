-- GA-072 item 6 (round 2): booking feedback on a 1 to 10 scale with follow-up tags.
-- NOT APPLIED. Apply from the Supabase dashboard SQL editor. Idempotent: safe to run twice.
-- Requires 20261223000001_confirmation_and_feedback.sql (booking_feedbacks, already applied).
--
-- The only removal is the rating CHECK this project created in that file (1 to 5), on a table that holds no data;
-- it is replaced by 1 to 10. Rows already stored with 1 to 5 would stay valid. No data is deleted.

BEGIN;

DO $$ BEGIN
  IF to_regclass('public.booking_feedbacks') IS NOT NULL THEN
    -- The inline CHECK from the first file is auto-named booking_feedbacks_rating_check.
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'booking_feedbacks_rating_check' AND conrelid = 'public.booking_feedbacks'::regclass) THEN
      ALTER TABLE booking_feedbacks DROP CONSTRAINT booking_feedbacks_rating_check;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'booking_feedbacks_rating_1_10') THEN
      ALTER TABLE booking_feedbacks ADD CONSTRAINT booking_feedbacks_rating_1_10 CHECK (rating BETWEEN 1 AND 10);
    END IF;

    ALTER TABLE booking_feedbacks ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}';

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'booking_feedbacks_tags_valid') THEN
      ALTER TABLE booking_feedbacks ADD CONSTRAINT booking_feedbacks_tags_valid CHECK (
        cardinality(tags) <= 5
        AND tags <@ ARRAY['easy_to_find','simple_checkout','clear_information','fast','good_price',
                          'payment_issue','confusing','slow','missing_information','other']::text[]
      );
    END IF;
  END IF;
END $$;

COMMIT;
