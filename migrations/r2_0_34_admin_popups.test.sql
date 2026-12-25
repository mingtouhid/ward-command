-- Verification checks for r2_0_34_admin_popups.sql
do $$
begin
  if to_regclass('public.ward_popup_messages') is null then
    raise exception 'Missing table public.ward_popup_messages';
  end if;
  if to_regclass('public.ward_popup_reads') is null then
    raise exception 'Missing table public.ward_popup_reads';
  end if;
  if not exists (
    select 1 from pg_tables
    where schemaname = 'public'
      and tablename in ('ward_popup_messages', 'ward_popup_reads')
      and rowsecurity = true
    having count(*) = 2
  ) then
    raise exception 'RLS must be enabled on both popup tables';
  end if;
  if exists (
    select 1 from pg_proc
    where pronamespace = 'public'::regnamespace
      and proname in (
        'ward_popup_inbox',
        'ward_popup_dismiss',
        'ward_admin_popup_list',
        'ward_admin_popup_upsert',
        'ward_admin_popup_set_active',
        'ward_admin_popup_delete'
      )
    having count(*) <> 6
  ) then
    raise exception 'Missing one or more public popup RPCs';
  end if;
end $$;
