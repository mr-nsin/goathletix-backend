-- 00 PREFLIGHT (read only). Run first. Tells you which earlier migrations are already applied.
select
  to_regclass('public.event_categories')                         is not null as m14_to_23_event_tables,
  exists (select 1 from information_schema.columns where table_name='events' and column_name='banner_url')            as m23_banner_url,
  exists (select 1 from information_schema.columns where table_name='events' and column_name='sport_details')         as m26_event_page_fields,
  to_regclass('public.registrations')                            is not null as m27_registrations,
  to_regclass('public.organizer_applications')                   is not null as m28_applications,
  exists (select 1 from information_schema.columns where table_name='organizer_private' and column_name='lite_verified_at') as m29_lite_check,
  exists (select 1 from pg_proc where proname='organizer_can_publish_paid')                                            as m1210_30_publish_gate,
  to_regclass('public.event_settings')                           is not null as ga071_0031_applied,
  to_regclass('public.waivers')                                  is not null as ga071_0036_applied,
  exists (select 1 from pg_extension where extname='supabase_vault')                                                   as vault_enabled,
  (select coalesce(string_agg(version, ', ' order by version), 'none')
     from supabase_migrations.schema_migrations where version >= '20261019000026')                                    as tracked_from_0026;
