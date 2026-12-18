# Plaintext PAN cleanup (manual, irreversible)

Goal: set `organizer_private.pan` to NULL for every row whose PAN is already stored encrypted in Supabase Vault
(`pan_secret_id`). After this, the only copy of a PAN is the encrypted one. Nothing in this folder is run by the repository,
the Supabase GitHub integration, or any agent. The owner runs every step.

Until it is done, `create_organizer_application` / `set_organizer_pan` may leave plaintext in `organizer_private.pan` for rows not yet
moved (finding F-53).

## 0. Before you start

- Migration `20261211000041_organizer_pan_vault_and_payout_gate.sql` is applied (Vault trigger and `get_organizer_pan`).
- You can reach the database on port 5432 (not from the office network) and you hold `DIRECT_URL` or `DATABASE_URL` in `goathletix-backend/.env`.
- Pick a quiet time. No organiser should be saving PAN details during the run.

## 1. Backup

Supabase dashboard, Database, Backups: take a backup or note a point-in-time recovery timestamp. Write the timestamp down.
Do not continue without it: the clear cannot be undone.

## 2. Verify Vault decryption of every row (read-only)

```
node scripts/check-pan-vault.js
```

It prints counts only and never a PAN. Continue only when it ends with `RESULT: every plaintext PAN decrypts from Vault` and
shows `not_backfilled: 0`, `secret_missing_in_vault: 0`, and `decrypts_to_plaintext` equal to `ready_to_clear`.
If it says NOT SAFE, stop. Re-run the backfill part of migration 0041 and check again. Exit code 2 means the check did not run.

Optional extra check in the SQL editor: `select length(get_organizer_pan('<an organiser id with a PAN>', null, 'support'));`
returns 10, and `organizer_audit_log` gets a `kyc.pan_read` row with `source: vault`.

## 3. Run the manual SQL

Open `supabase/manual/20261211000042_FINAL_clear_plaintext_pan.sql` in the SQL editor and run it once. It repeats the checks inside
a transaction, refuses to proceed if any row does not decrypt, and only clears rows whose Vault copy matches.

## 4. Verify

```
node scripts/check-pan-vault.js
```

Now `plaintext_rows: 0` and `ready_to_clear: 0`. Then, in the app, open a KYC review as platform staff: the PAN still shows as
`XXXXXX` plus the last four, and a reveal (request, second staff approval, reveal) still returns the PAN. If a reveal fails, restore
from the backup of step 1.

## 5. Record it

The SQL file inserts its own version into `supabase_migrations.schema_migrations`. Note the date in `04 Delivery/GA-071-organiser-dashboard-critical-review.md`
(finding F-53) and in `supabase/manual/README.md`.
