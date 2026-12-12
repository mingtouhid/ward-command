-- Verification checks for r2_0_26_nurse_bdft_resident_exclusion.
do $$
declare
  v_def text;
begin
  if exists (
    select 1
    from public.bdft_bed_owners o
    join public.residents r on r.id = o.resident_id
    where lower(coalesce(r.role, '')) in ('nurse', 'intern', 'office_admin', 'consultant', 'viewer')
  ) then
    raise exception 'Non-resident role still owns BDFT beds';
  end if;

  if exists (
    select 1
    from public.residents r
    where lower(coalesce(r.role, '')) in ('nurse', 'intern', 'office_admin', 'viewer')
      and (r.bdft_short is not null or r.bdft_batch is not null or r.bdft_order is not null)
  ) then
    raise exception 'Non-resident role still retains BDFT metadata';
  end if;

  select pg_get_functiondef('public.bdft_compute(text[],text[])'::regprocedure) into v_def;
  if v_def not ilike '%nurse%' then
    raise exception 'bdft_compute must exclude nurse';
  end if;

  select pg_get_functiondef('public.ward_bdft_move(uuid,integer,text,text,boolean)'::regprocedure) into v_def;
  if v_def not ilike '%nurse%' or v_def not ilike '%office_admin%' then
    raise exception 'ward_bdft_move must exclude nurse and office_admin';
  end if;

  if has_function_privilege('anon', 'public.bdft_compute(text[],text[])', 'execute')
     or has_function_privilege('authenticated', 'public.bdft_compute(text[],text[])', 'execute') then
    raise exception 'bdft_compute must remain internal';
  end if;

  if has_function_privilege('anon', 'public.ward_residents_role_guard()', 'execute')
     or has_function_privilege('authenticated', 'public.ward_residents_role_guard()', 'execute') then
    raise exception 'ward_residents_role_guard must remain internal';
  end if;
end;
$$;
