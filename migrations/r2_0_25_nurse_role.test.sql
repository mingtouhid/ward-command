-- Structural, security, and behavioral verification for r2_0_25_nurse_role.
do $$
declare
  v_rls boolean;
  v_force boolean;
  v_fn regprocedure;
begin
  select c.relrowsecurity, c.relforcerowsecurity
    into v_rls, v_force
  from pg_class c
  where c.oid = 'public.ward_nurse_sessions'::regclass;

  if v_rls is distinct from true or v_force is distinct from true then
    raise exception 'ward_nurse_sessions must have forced RLS enabled';
  end if;

  if has_table_privilege('anon','public.ward_nurse_sessions','select')
     or has_table_privilege('authenticated','public.ward_nurse_sessions','select') then
    raise exception 'Direct ward_nurse_sessions table access must remain revoked';
  end if;

  v_fn := to_regprocedure('public.ward_nurse_read_state(uuid)');
  if v_fn is null or not has_function_privilege('anon', v_fn, 'execute') then
    raise exception 'ward_nurse_read_state(uuid) must exist and be executable by anon';
  end if;

  if has_function_privilege('anon', 'public.ward_nurse_actor(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.ward_nurse_actor(uuid)', 'execute') then
    raise exception 'ward_nurse_actor(uuid) must remain internal';
  end if;

  if has_function_privilege('anon', 'public.ward_med_actor(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.ward_med_actor(uuid)', 'execute') then
    raise exception 'ward_med_actor(uuid) must remain internal';
  end if;
end;
$$;
