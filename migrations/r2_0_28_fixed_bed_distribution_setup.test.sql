-- Verification tests for r2_0_28_fixed_bed_distribution_setup.sql
-- Safe to run standalone (rolls back inside transaction).

begin;

do $$
declare
  v_oa_id text;
  v_oa_tok uuid;
  v_admin_id text;
  v_admin_tok uuid;
  v_res_id text;
  v_res_tok uuid;
  v_read jsonb;
  v_saved jsonb;
  v_bed_1 text;
  v_bed_2 text;
  v_target_res text;
  v_orig_owners jsonb;
  v_test_owners jsonb;
begin
  select id into v_oa_id
  from public.residents
  where active is true and lower(coalesce(role, '')) = 'office_admin'
  limit 1;

  select id into v_admin_id
  from public.residents
  where active is true and lower(coalesce(role, '')) in ('admin', 'sr')
  limit 1;

  select id into v_res_id
  from public.residents
  where active is true and lower(coalesce(role, '')) = 'resident'
  limit 1;

  if v_oa_id is null or v_admin_id is null or v_res_id is null then
    raise exception 'Test setup missing required active accounts';
  end if;

  insert into private.office_admin_sessions(resident_id)
  values (v_oa_id)
  returning token into v_oa_tok;

  insert into public.ward_sessions(resident_id, role)
  values (v_admin_id, 'admin')
  returning token into v_admin_tok;

  insert into public.ward_sessions(resident_id, role)
  values (v_res_id, 'resident')
  returning token into v_res_tok;

  -- 1. Office Admin can read fixed beds without patient/occupancy leakage
  v_read := public.office_admin_read_fixed_beds(v_oa_tok);
  if coalesce((v_read->>'ok')::boolean, false) is not true then
    raise exception 'office_admin_read_fixed_beds failed: %', v_read;
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_read->'beds') b
    where b ? 'current_patient_id' or b ? 'occupied' or b ? 'patient_id'
  ) then
    raise exception 'office_admin_read_fixed_beds exposed occupancy/patient fields';
  end if;

  -- 2. Non-office-admin token cannot call office_admin_read_fixed_beds
  begin
    perform public.office_admin_read_fixed_beds(v_admin_tok);
    raise exception 'Expected admin token to be rejected by office_admin_read_fixed_beds';
  exception when insufficient_privilege then
    null;
  end;

  -- 3. Non-admin resident cannot call ward_admin_save_fixed_beds
  begin
    perform public.ward_admin_save_fixed_beds(v_res_tok, '[]'::jsonb);
    raise exception 'Expected resident token to be rejected by ward_admin_save_fixed_beds';
  exception when insufficient_privilege then
    null;
  end;

  -- 4. Duplicate bed in payload must fail cleanly
  select id into v_bed_1 from public.beds where active is not false order by id limit 1;
  select id into v_bed_2 from public.beds where active is not false and id <> v_bed_1 order by id limit 1;
  v_target_res := v_res_id;

  begin
    perform public.office_admin_save_fixed_beds(
      v_oa_tok,
      jsonb_build_array(
        jsonb_build_object('bedId', v_bed_1, 'residentId', v_res_id),
        jsonb_build_object('bedId', v_bed_1, 'residentId', v_admin_id)
      )
    );
    raise exception 'Expected duplicate bed assignment to fail';
  exception when others then
    if sqlerrm not ilike '%cannot be assigned to more than one resident%' then
      raise;
    end if;
  end;

  -- 5. Snapshot original owners, save via Office Admin, verify via Admin save too
  select coalesce(jsonb_agg(jsonb_build_object('bedId', o.bed_id, 'residentId', o.resident_id)), '[]'::jsonb)
  into v_orig_owners
  from public.bdft_bed_owners o;

  v_test_owners := jsonb_build_array(
    jsonb_build_object('bedId', v_bed_1, 'residentId', v_target_res),
    jsonb_build_object('bedId', v_bed_2, 'residentId', v_admin_id)
  );

  v_saved := public.office_admin_save_fixed_beds(v_oa_tok, v_test_owners);
  if jsonb_array_length(v_saved->'owners') <> 2 then
    raise exception 'office_admin_save_fixed_beds did not persist 2 rows: %', v_saved->'owners';
  end if;

  v_saved := public.ward_admin_save_fixed_beds(v_admin_tok, v_orig_owners);
  if coalesce((v_saved->>'ok')::boolean, false) is not true then
    raise exception 'ward_admin_save_fixed_beds failed: %', v_saved;
  end if;

  -- 6. Internal helper must not be executable by anon/authenticated
  if has_function_privilege('anon', 'private.bdft_replace_fixed_bed_owners(text,jsonb)', 'execute')
     or has_function_privilege('authenticated', 'private.bdft_replace_fixed_bed_owners(text,jsonb)', 'execute') then
    raise exception 'private.bdft_replace_fixed_bed_owners must remain internal';
  end if;
end $$;

rollback;
