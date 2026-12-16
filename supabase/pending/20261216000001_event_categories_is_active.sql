-- GA-071 B1: ticket types are never deleted, only switched off. Additive and idempotent. NOT in supabase/migrations on purpose.
ALTER TABLE IF EXISTS event_categories
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
