#!/usr/bin/env node
/**
 * Read-only check before the irreversible plaintext PAN cleanup (supabase/manual/20261211000042_FINAL_clear_plaintext_pan.sql).
 * Prints COUNTS ONLY. It never selects, prints or logs a PAN or a decrypted secret.
 *
 *   node scripts/check-pan-vault.js
 *
 * Needs DIRECT_URL or DATABASE_URL (read from goathletix-backend/.env or the environment) and a role that can read
 * vault.decrypted_secrets. Port 5432 is firewalled on the office network: run it from a network that can reach the database.
 * Exit code 0 = safe to continue, 1 = do NOT run the cleanup, 2 = could not check.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { Client } = require('pg');

const SQL = `
SELECT
  count(*)::int                                                                   AS organiser_rows,
  count(*) FILTER (WHERE p.pan IS NOT NULL)::int                                  AS plaintext_rows,
  count(*) FILTER (WHERE p.pan IS NOT NULL AND p.pan_secret_id IS NULL)::int      AS not_backfilled,
  count(*) FILTER (WHERE p.pan IS NOT NULL AND p.pan_secret_id IS NOT NULL)::int  AS ready_to_clear,
  count(*) FILTER (WHERE p.pan IS NOT NULL AND d.decrypted_secret = upper(btrim(p.pan)))::int AS decrypts_to_plaintext,
  count(*) FILTER (WHERE p.pan_secret_id IS NOT NULL AND d.id IS NULL)::int       AS secret_missing_in_vault,
  count(*) FILTER (WHERE p.pan_secret_id IS NOT NULL AND d.id IS NOT NULL AND d.decrypted_secret ~ '^[A-Z]{5}[0-9]{4}[A-Z]$')::int AS vault_rows_valid_shape
FROM organizer_private p
LEFT JOIN vault.decrypted_secrets d ON d.id = p.pan_secret_id`;

async function main() {
  const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
  if (!url) {
    console.error('DIRECT_URL or DATABASE_URL is not set');
    return 2;
  }
  const client = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    await client.query('BEGIN READ ONLY');
    const { rows } = await client.query(SQL);
    await client.query('ROLLBACK');
    const r = rows[0];
    for (const [k, v] of Object.entries(r)) console.log(`${k}: ${v}`);
    const ok = r.not_backfilled === 0 && r.secret_missing_in_vault === 0 && r.decrypts_to_plaintext === r.ready_to_clear;
    console.log(ok ? 'RESULT: every plaintext PAN decrypts from Vault. Safe to continue with the cleanup steps.' : 'RESULT: NOT SAFE. Do not run the cleanup.');
    return ok ? 0 : 1;
  } finally {
    await client.end();
  }
}

main().then(
  (code) => process.exit(code),
  (err) => {
    // Message only; connection strings are never printed.
    console.error(`check failed: ${err && err.code ? err.code : 'error'}`);
    process.exit(2);
  },
);
