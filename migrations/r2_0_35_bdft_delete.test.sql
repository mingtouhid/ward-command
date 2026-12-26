-- Verification checks for r2_0_35_bdft_delete.sql
do $$
declare
  v_def text;
begin
  if to_regprocedure('public.ward_bdft_delete(uuid,text)') is null then
    raise exception 'Missing function public.ward_bdft_delete(uuid, text)';
  end if;

  select pg_get_functiondef('public.ward_bdft_delete(uuid,text)'::regprocedure) into v_def;
  if v_def is null or position('d.created_by <> a.actor_id' in v_def) = 0 then
    raise exception 'ward_bdft_delete must enforce maker-only deletion';
  end if;

  if not has_function_privilege('anon', 'public.ward_bdft_delete(uuid,text)', 'execute') then
    raise exception 'anon must be able to invoke ward_bdft_delete via session token';
  end if;
end $$;
