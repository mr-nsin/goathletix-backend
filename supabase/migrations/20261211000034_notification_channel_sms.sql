-- 0034: add 'sms' to the notification_channel enum (GA-071 Phase 3, communicate and notification log).
--
-- RUN THIS FILE ON ITS OWN, BEFORE 0035. Postgres cannot USE an enum value in the same transaction that added it (55P04), and the
-- Supabase SQL editor runs a pasted script as one transaction, so this is deliberately a one-statement file with no BEGIN / COMMIT.
-- The statement is idempotent (IF NOT EXISTS), so re-running is safe.
--
-- Why an enum change and not a text column: organizer_broadcasts.channel (0022) and notifications.channel (0018) use this enum, and the
-- demo's Communicate screen offers Email, SMS, WhatsApp and In-app. The existing values are in_app, email, push, whatsapp.
--
-- Contract note (CLAUDE.md section 5): DTOs import enums from @prisma/client. After applying, the Prisma enum NotificationChannel must
-- gain `sms` (already mirrored in prisma/schema.prisma in this change) and `npx prisma generate` must be run. Adding a value is
-- backwards compatible for readers that tolerate unknown values; a switch over NotificationChannel in the code needs a new branch.
--
-- Rollback: Postgres cannot remove an enum value. Leave it unused instead.
-- NOT APPLIED from the repository.

ALTER TYPE notification_channel ADD VALUE IF NOT EXISTS 'sms';
