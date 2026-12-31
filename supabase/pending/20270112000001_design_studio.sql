-- The organiser certificate, ticket and number designers save more than the older columns hold (template, fonts, layout,
-- small images). The extra settings live in one jsonb column per table. Additive and idempotent.
BEGIN;

ALTER TABLE certificate_templates ADD COLUMN IF NOT EXISTS design jsonb
  CHECK (design IS NULL OR pg_column_size(design) <= 1572864);
ALTER TABLE event_ticket_designs ADD COLUMN IF NOT EXISTS design jsonb
  CHECK (design IS NULL OR pg_column_size(design) <= 1572864);
ALTER TABLE event_number_schemes ADD COLUMN IF NOT EXISTS design jsonb
  CHECK (design IS NULL OR pg_column_size(design) <= 1572864);

COMMIT;
