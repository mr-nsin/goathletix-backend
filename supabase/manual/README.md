# supabase/manual

SQL kept here is NOT applied by the Supabase GitHub integration (it only reads `supabase/migrations/`).
Run these by hand in the Supabase dashboard SQL editor, only when the stated conditions hold.

| File | Run when | Why it is manual |
| --- | --- | --- |
| `20261211000042_FINAL_clear_plaintext_pan.sql` | After migration 0041 is applied, Vault decryption is verified (`has_organizer_pan` true, `get_organizer_pan` returns the PAN as service role) and a backup exists | Sets the legacy plaintext `organizer_private.pan` to NULL. Irreversible. |

After running a file here, record it: insert its version into `supabase_migrations.schema_migrations`.
