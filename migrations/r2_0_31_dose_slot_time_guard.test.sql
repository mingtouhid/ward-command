-- Verification tests for r2_0_31_dose_slot_time_guard (runs inside a rolled-back transaction)
begin;

do $$
declare
  v_res_id text;
  v_nurse_id text;
  v_res_tok uuid := gen_random_uuid();
  v_nurse_tok uuid := gen_random_uuid();
  v_pid text := '__test_time_guard_pt_' || replace(gen_random_uuid()::text, '-', '');
  v_oid text := '__test_time_guard_ord_' || replace(gen_random_uuid()::text, '-', '');
  v_today_ist date := (now() at time zone 'Asia/Kolkata')::date;
  v_tomorrow text := to_char(v_today_ist + 1, 'YYYY-MM-DD');
  v_yesterday text := to_char(v_today_ist - 1, 'YYYY-MM-DD');
  v_res jsonb;
begin
  select id into v_res_id
  from public.residents
  where active = true and lower(coalesce(role, '')) in ('resident', 'admin', 'sr')
  limit 1;

  select id into v_nurse_id
  from public.residents
  where active = true and lower(coalesce(role, '')) = 'nurse'
  limit 1;

  if v_res_id is null or v_nurse_id is null then
    raise exception 'Missing active resident or nurse account in residents table';
  end if;

  insert into public.ward_sessions(token, resident_id, role, expires_at)
  values (v_res_tok, v_res_id, 'resident', now() + interval '1 hour');

  insert into public.ward_nurse_sessions(token, resident_id, expires_at)
  values (v_nurse_tok, v_nurse_id, now() + interval '1 hour');

  insert into public.patients(id, patient_code, name, age, sex, hospital_no, diagnosis, admitted_at, active_status)
  values (v_pid, 'TST-TG', 'Test Time Guard Patient', 30, 'M', 'UHID-TG-1', 'Observation', now() - interval '2 days', 'admitted');

  insert into public.medication_orders(id, patient_id, drug, dose, route, frequency, scheduled_time, start_date, status, created_by)
  values (v_oid, v_pid, 'Inj. Thiamine', '100mg', 'IM', 'BD', '08:00', v_yesterday::date, 'active', v_res_id);

  -- 1. Future date scheduled dose must be rejected for nurse role
  begin
    perform public.ward_record_medication_dose(
      v_nurse_tok,
      jsonb_build_object(
        'id', 'dose_' || v_oid || '_' || v_tomorrow || '_am',
        'order_id', v_oid,
        'patient_id', v_pid,
        'status', 'given'
      )
    );
    raise exception 'Expected future-date scheduled dose to fail for nurse';
  exception when others then
    if sqlerrm not like '%cannot be recorded early%' then
      raise exception 'Unexpected error for future-date dose: %', sqlerrm;
    end if;
  end;

  -- 2. Future date scheduled dose remains unrestricted for non-nurse writer role
  v_res := public.ward_record_medication_dose(
    v_res_tok,
    jsonb_build_object(
      'id', 'dose_' || v_oid || '_' || v_tomorrow || '_am',
      'order_id', v_oid,
      'patient_id', v_pid,
      'status', 'given'
    )
  );
  if coalesce((v_res->>'ok')::boolean, false) is not true then
    raise exception 'Expected resident role to bypass nurse slot time guard, got %', v_res;
  end if;

  -- 3. Future date reset back to pending must still be allowed for nurse
  v_res := public.ward_record_medication_dose(
    v_nurse_tok,
    jsonb_build_object(
      'id', 'dose_' || v_oid || '_' || v_tomorrow || '_am',
      'order_id', v_oid,
      'patient_id', v_pid,
      'status', 'pending'
    )
  );
  if coalesce((v_res->>'ok')::boolean, false) is not true then
    raise exception 'Expected pending reset to succeed, got %', v_res;
  end if;

  -- 4. Unscheduled SOS / custom dose must still succeed anytime for nurse
  v_res := public.ward_record_medication_dose(
    v_nurse_tok,
    jsonb_build_object(
      'id', 'd_sos_' || replace(gen_random_uuid()::text, '-', ''),
      'order_id', v_oid,
      'patient_id', v_pid,
      'status', 'given'
    )
  );
  if coalesce((v_res->>'ok')::boolean, false) is not true then
    raise exception 'Expected SOS dose to succeed anytime, got %', v_res;
  end if;

  -- 5. Earlier IST day catch-up slot must succeed for nurse
  v_res := public.ward_record_medication_dose(
    v_nurse_tok,
    jsonb_build_object(
      'id', 'dose_' || v_oid || '_' || v_yesterday || '_eve',
      'order_id', v_oid,
      'patient_id', v_pid,
      'status', 'given'
    )
  );
  if coalesce((v_res->>'ok')::boolean, false) is not true then
    raise exception 'Expected past-day catch-up dose to succeed, got %', v_res;
  end if;

  -- 6. Same-day evening slot check for nurse (runs dynamically when server IST clock is before 16:55)
  if (now() at time zone 'Asia/Kolkata')::time < time '16:55' then
    begin
      perform public.ward_record_medication_dose(
        v_nurse_tok,
        jsonb_build_object(
          'id', 'dose_' || v_oid || '_' || to_char(v_today_ist, 'YYYY-MM-DD') || '_eve',
          'order_id', v_oid,
          'patient_id', v_pid,
          'status', 'given'
        )
      );
      raise exception 'Expected same-day evening dose before 16:55 IST to fail for nurse';
    exception when others then
      if sqlerrm not like '%Evening dose opens at 5:00 PM IST%' then
        raise exception 'Unexpected error for early evening dose: %', sqlerrm;
      end if;
    end;
  end if;
end $$;

rollback;
