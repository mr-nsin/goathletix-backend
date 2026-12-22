-- GA-072 item 2 (round 2): booking-confirmation styles saved in the database.
-- NOT APPLIED. Apply from the Supabase dashboard SQL editor. Idempotent: safe to run twice.
-- Requires 20261223000001_confirmation_and_feedback.sql (already applied) for event_settings.confirmation_template.
--
-- The ONLY removal is DROP CONSTRAINT event_settings_confirmation_template_check: a CHECK this project created in
-- 20261223000001 (a hard-coded list of four looks). It is replaced by a foreign key to the new catalogue below, so a new
-- look is a row here, not a schema change. No data is deleted. Until this file runs, the API serves the same seven
-- styles from code and keeps validating against the code list.

BEGIN;

CREATE TABLE IF NOT EXISTS confirmation_styles (
  key         text PRIMARY KEY CHECK (key ~ '^[a-z0-9-]{1,40}$'),
  name        text NOT NULL,
  description text NOT NULL DEFAULT '',
  sort        smallint NOT NULL DEFAULT 0,
  is_active   boolean NOT NULL DEFAULT true,
  -- { "accent": "#hex hint", "animation": "id of the motion sequence", "sample": true }
  config      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);

INSERT INTO confirmation_styles (key, name, description, sort, config) VALUES
  ('classic',     'Classic',     'Animated tick and confetti, then printed tickets that slide out of a slot. The default.', 10, '{"animation":"tick-confetti-print","accent":"#37DAC3"}'),
  ('pass',        'Ticket pass', 'A pass slides out of a slot, tears along its perforation and a scan line sweeps the QR code.', 20, '{"animation":"slot-slide-scan","accent":"#2C3D8F"}'),
  ('boarding',    'Boarding pass','A split boarding-pass layout that flips open, with date and time settling like a departure board.', 30, '{"animation":"flip-departure-board","accent":"#0EA5E9"}'),
  ('stamp',       'Stamp',       'A paper ticket with a CONFIRMED seal that presses in with a small shake.', 40, '{"animation":"seal-stamp","accent":"#DC2626"}'),
  ('celebration', 'Celebration', 'A confetti burst, the order number counting up, and a ribbon unfurling over the event cover.', 50, '{"animation":"burst-countup-ribbon","accent":"#F59E0B"}'),
  ('minimal-tick','Minimal tick','One drawn tick, then a calm summary that fades in. Nothing else moves.', 60, '{"animation":"tick-draw-calm","accent":"#16A34A"}'),
  ('wallet',      'Wallet',      'Tickets stack and slide into a wallet, with a Save ticket button.', 70, '{"animation":"card-stack-wallet","accent":"#7C3AED"}')
ON CONFLICT (key) DO NOTHING;

-- RLS on with no policy: the API reads it with the service key; the browser (anon and signed-in keys) cannot.
ALTER TABLE confirmation_styles ENABLE ROW LEVEL SECURITY;

-- Replace the hard-coded CHECK (project-created earlier) with a foreign key to the catalogue.
DO $$ BEGIN
  IF to_regclass('public.event_settings') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'event_settings_confirmation_template_check') THEN
      ALTER TABLE event_settings DROP CONSTRAINT event_settings_confirmation_template_check;
    END IF;
    -- Any value outside the catalogue (there should be none) falls back to the default before the key is enforced.
    UPDATE event_settings SET confirmation_template = 'classic'
      WHERE confirmation_template NOT IN (SELECT key FROM confirmation_styles);
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'event_settings_confirmation_template_fkey') THEN
      ALTER TABLE event_settings
        ADD CONSTRAINT event_settings_confirmation_template_fkey
        FOREIGN KEY (confirmation_template) REFERENCES confirmation_styles (key) ON UPDATE CASCADE;
    END IF;
  END IF;
END $$;

COMMIT;
