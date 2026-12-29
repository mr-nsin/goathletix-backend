-- Per-field locks on changes participants make themselves (name, ticket type, category, team, photo, team members).
-- Additive and idempotent. The organiser can still change anything.
ALTER TABLE IF EXISTS public.event_settings ADD COLUMN IF NOT EXISTS locked_fields text[] NOT NULL DEFAULT '{}';
