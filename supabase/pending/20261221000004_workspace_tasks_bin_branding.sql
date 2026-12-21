-- GA-071: organiser workspace pages (task manager, recycle bin, branding). Additive and idempotent.
-- NOT APPLIED. Apply from the Supabase dashboard SQL editor. No DROP, TRUNCATE or unqualified DELETE.
-- Until it is applied the API still works and never answers 500 for these:
--   * tasks: the Task manager says "not set up yet" (503 with a plain message).
--   * recycle bin: deleted drafts are found by publication_status = 'archived'; the "deleted on" date is unknown, so the
--     30-day window is not enforced until events.deleted_at exists.
--   * branding: everything except the accent colour is saved (brand_color is skipped and the screen says so).
-- Rollback hint (comments only): -- DROP TABLE organiser_tasks; ALTER TABLE events DROP COLUMN deleted_at; ALTER TABLE organizers DROP COLUMN brand_color;

BEGIN;

CREATE TABLE IF NOT EXISTS organiser_tasks (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id     uuid NOT NULL REFERENCES organizers (id) ON DELETE CASCADE,
  event_id         uuid REFERENCES events (id) ON DELETE CASCADE,
  title            text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  due_date         date,
  priority         text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
  status           text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
  assignee_user_id uuid,
  created_by       uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  completed_at     timestamptz
);

CREATE INDEX IF NOT EXISTS idx_organiser_tasks_org ON organiser_tasks (organizer_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_organiser_tasks_event ON organiser_tasks (event_id) WHERE event_id IS NOT NULL;

-- The API uses the service key. RLS on with no policy keeps the browser (anon and signed-in keys) out.
ALTER TABLE organiser_tasks ENABLE ROW LEVEL SECURITY;

-- Recycle bin: when a draft was deleted (the event row is kept, publication_status = 'archived').
ALTER TABLE IF EXISTS events
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
UPDATE events SET deleted_at = COALESCE(updated_at, now())
  WHERE publication_status = 'archived' AND deleted_at IS NULL;

-- Branding: the accent colour on the public organiser block, as #RRGGBB.
ALTER TABLE IF EXISTS organizers
  ADD COLUMN IF NOT EXISTS brand_color text;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'organizers_brand_color_hex') THEN
    ALTER TABLE organizers
      ADD CONSTRAINT organizers_brand_color_hex CHECK (brand_color IS NULL OR brand_color ~ '^#[0-9a-fA-F]{6}$');
  END IF;
END $$;

COMMIT;
