-- Verification tests for r2_0_30_radiology_investigations (runs cleanly inside rolled-back transaction)
begin;

do $$
declare
  v_intern_id text;
  v_res_id text;
  v_intern_tok uuid := gen_random_uuid();
  v_res_tok uuid := gen_random_uuid();
  v_pid text := '__test_rad_pt_' || replace(gen_random_uuid()::text, '-', '');
  v_rep_id text := 'lab-test-rad-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  v_op1 text := 'lop-rad-1-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  v_op2 text := 'lop-rad-2-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  v_long_findings text := repeat('Mild diffuse hepatic steatosis noted; biliary tree nondilated; pancreas, spleen and bilateral kidneys unremarkable. ', 5);
  v_saved jsonb;
  v_hist jsonb;
  v_edited jsonb;
  v_row_txt text;
  v_dept text;
begin
  select id into v_intern_id from public.residents where active = true and lower(coalesce(role, '')) = 'intern' limit 1;
  select id into v_res_id from public.residents where active = true and lower(coalesce(role, '')) in ('resident', 'admin', 'sr') limit 1;

  if v_intern_id is null or v_res_id is null then
    raise exception 'Missing active intern or resident account in residents table';
  end if;

  insert into public.ward_intern_sessions(token, resident_id, expires_at)
  values (v_intern_tok, v_intern_id, now() + interval '1 hour');

  insert into public.ward_sessions(token, resident_id, role, expires_at)
  values (v_res_tok, v_res_id, 'resident', now() + interval '1 hour');

  insert into public.patients(id, patient_code, name, age, sex, hospital_no, diagnosis, admitted_at, active_status)
  values (v_pid, 'TST-RAD', 'Test Radiology Patient', 31, 'M', 'UHID-RAD-1', 'Observation', now() - interval '2 days', 'admitted');

  -- 1. Intern saves radiology report with USG (>200 chars free-text findings) and X-Ray (no unit, no ref range)
  v_saved := public.ward_intern_save_lab_report(
    v_intern_tok,
    jsonb_build_object(
      'id', v_rep_id,
      'op_id', v_op1,
      'action', 'save',
      'patient_id', v_pid,
      'department', 'radiology',
      'reported_at', to_char((now() - interval '1 hour') at time zone 'Asia/Kolkata', 'YYYY-MM-DD') || 'T00:00:00+05:30',
      'panels', jsonb_build_array('Radiology'),
      'confirmed', true,
      'results', jsonb_build_array(
        jsonb_build_object(
          'test_code', 'rad_usg',
          'test_name_printed', 'USG — Whole abdomen',
          'value_num', null,
          'value_text', v_long_findings,
          'unit', null,
          'ref_low', null,
          'ref_high', null,
          'flag', null,
          'field_state', 'green',
          'confirmed', true,
          'sort_order', 1
        ),
        jsonb_build_object(
          'test_code', 'rad_xray',
          'test_name_printed', 'X-Ray — Chest PA',
          'value_num', null,
          'value_text', 'Clear lung fields bilaterally. Normal cardiothoracic ratio. No pneumothorax or effusion.',
          'unit', null,
          'ref_low', null,
          'ref_high', null,
          'flag', null,
          'field_state', 'green',
          'confirmed', true,
          'sort_order', 2
        )
      )
    )
  );
  if coalesce((v_saved->>'ok')::boolean, false) is not true then
    raise exception 'Expected ok=true saving intern radiology report, got %', v_saved;
  end if;

  select department into v_dept from public.lab_reports where id = v_rep_id;
  if v_dept <> 'radiology' then
    raise exception 'Expected department=radiology, got %', v_dept;
  end if;

  select value_text into v_row_txt from public.lab_results where report_id = v_rep_id and test_code = 'rad_usg';
  if length(v_row_txt) <= 200 or v_row_txt <> btrim(v_long_findings) then
    raise exception 'Expected full >200 char findings preserved, got length %', coalesce(length(v_row_txt), 0);
  end if;

  -- 2. Resident reads history and edits study title + findings cleanly
  v_hist := public.ward_read_lab_history(v_res_tok, v_pid);
  if not exists (
    select 1 from jsonb_array_elements(v_hist->'lab_reports') lr
    where lr->>'id' = v_rep_id and lr->>'department' = 'radiology'
  ) then
    raise exception 'Expected radiology report in ward_read_lab_history';
  end if;

  v_edited := public.ward_save_lab_report(
    v_res_tok,
    jsonb_build_object(
      'id', v_rep_id,
      'op_id', v_op2,
      'action', 'save',
      'patient_id', v_pid,
      'department', 'radiology',
      'reported_at', to_char((now() - interval '1 hour') at time zone 'Asia/Kolkata', 'YYYY-MM-DD') || 'T00:00:00+05:30',
      'panels', jsonb_build_array('Radiology'),
      'confirmed', true,
      'results', jsonb_build_array(
        jsonb_build_object(
          'test_code', 'rad_ct',
          'test_name_printed', 'CT — NCCT Brain',
          'value_num', null,
          'value_text', 'No acute intracranial haemorrhage, infarct, or midline shift.',
          'unit', null,
          'field_state', 'green',
          'confirmed', true,
          'sort_order', 1
        )
      )
    )
  );
  if coalesce((v_edited->>'changed')::boolean, false) is not true then
    raise exception 'Expected changed=true after radiology edit, got %', v_edited;
  end if;
end $$;

rollback;
