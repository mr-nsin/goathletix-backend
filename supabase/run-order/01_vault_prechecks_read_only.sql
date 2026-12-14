-- 01 VAULT PRE-CHECKS (read only). Run before 20261211000041. Both queries must return rows.
select extname, extversion from pg_extension where extname in ('supabase_vault', 'pgsodium');
select proname, pg_get_function_identity_arguments(oid) from pg_proc
 where pronamespace = 'vault'::regnamespace and proname in ('create_secret', 'update_secret');
