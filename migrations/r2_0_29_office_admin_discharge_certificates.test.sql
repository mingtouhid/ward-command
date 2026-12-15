-- Verification tests for r2_0_29_office_admin_discharge_certificates (runs cleanly inside rolled-back transaction)
begin;

do $$
declare
  v_res_id text;
  v_oa_id text;
  v_nurse_id text;
  v_w_tok uuid := gen_random_uuid();
  v_oa_tok uuid := gen_random_uuid();
  v_nurse_tok uuid := gen_random_uuid();
  v_pid text := '__test_oa_dcert_' || replace(gen_random_uuid()::text, '-', '');
  v_dis_t1 timestamptz := now() - interval '2 hours';
  v_dis_t2 timestamptz := now() - interval '1 hour';
  v_pdf1 text := encode(convert_to(rpad('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n%%EOF\n', 140, ' '), 'UTF8'), 'base64');
  v_pdf2 text := encode(convert_to(rpad('%PDF-1.4\n1 0 obj\n<< /Mod 2 >>\nendobj\ntrailer\n%%EOF\n', 150, ' '), 'UTF8'), 'base64');
  v_up1 jsonb;
  v_up2 jsonb;
  v_list jsonb;
  v_get jsonb;
  v_row_cnt integer;
  v_blocked boolean;
begin
  select id into v_res_id from public.residents where active = true and lower(coalesce(role, '')) in ('resident', 'admin', 'sr') limit 1;
  select id into v_oa_id from public.residents where active = true and lower(coalesce(role, '')) = 'office_admin' limit 1;
  select id into v_nurse_id from public.residents where active = true and lower(coalesce(role, '')) = 'nurse' limit 1;

  if v_res_id is null or v_oa_id is null then
    raise exception 'Missing test resident or office_admin account in residents table';
  end if;

  insert into public.ward_sessions(token, resident_id, role, expires_at)
  values (v_w_tok, v_res_id, 'resident', now() + interval '1 hour');

  insert into private.office_admin_sessions(token, resident_id, expires_at)
  values (v_oa_tok, v_oa_id, now() + interval '1 hour');

  insert into public.patients(id, patient_code, name, age, sex, hospital_no, mrd_no, diagnosis, admitted_at, discharged_at, discharge_mode, discharge_outcome, active_status)
  values (v_pid, 'TST-DC', 'Test OA Cert Patient', 34, 'M', 'UHID-OA-999', '999/26', 'Test Diagnosis', now() - interval '3 days', v_dis_t1, 'advice', 'improved', 'discharged');

  -- 1. Non-clinical nurse session must be blocked
  if v_nurse_id is not null then
    insert into public.ward_sessions(token, resident_id, role, expires_at)
    values (v_nurse_tok, v_nurse_id, 'nurse', now() + interval '1 hour');
    v_blocked := false;
    begin
      perform public.ward_office_cert_upsert(v_nurse_tok, v_pid, v_pdf1, '{}'::jsonb);
    exception when others then
      v_blocked := true;
    end;
    if not v_blocked then
      raise exception 'Nurse session should not be allowed to upload discharge certificates';
    end if;
  end if;

  -- 2. First discharge certificate upload succeeds as revision 1
  v_up1 := public.ward_office_cert_upsert(v_w_tok, v_pid, v_pdf1, jsonb_build_object('discharged_at', v_dis_t1, 'page_count', 2, 'file_name', 'Cert-V1.pdf'));
  if coalesce((v_up1->>'ok')::boolean, false) is not true or (v_up1->>'revision')::int <> 1 then
    raise exception 'Expected initial revision=1, got %', v_up1;
  end if;

  -- 3. Modifying the discharge certificate overwrites the same cert row cleanly without retaining old PDF
  v_up2 := public.ward_office_cert_upsert(v_w_tok, v_pid, v_pdf2, jsonb_build_object('discharged_at', v_dis_t1, 'page_count', 3, 'file_name', 'Cert-V2.pdf'));
  if (v_up2->>'cert_id') <> (v_up1->>'cert_id') or (v_up2->>'revision')::int <> 2 then
    raise exception 'Expected in-place update revision=2 on same cert_id, got %', v_up2;
  end if;

  -- Simulate discharged_at timestamp edited in ward_edit_discharge; cert_id stays stable and still single-row
  update public.patients set discharged_at = v_dis_t2 where id = v_pid;
  update public.discharge_certificates set discharged_at = v_dis_t2 where id = (v_up1->>'cert_id');
  v_up2 := public.ward_office_cert_upsert(v_w_tok, v_pid, v_pdf2, jsonb_build_object('discharged_at', v_dis_t2, 'page_count', 3, 'file_name', 'Cert-V2b.pdf'));

  select count(*)::int into v_row_cnt from private.office_admin_discharge_certificates where patient_id = v_pid;
  if v_row_cnt <> 1 then
    raise exception 'Expected exactly 1 stored PDF row (no old copy retained), found %', v_row_cnt;
  end if;

  -- 4. Office Admin list excludes pdf_bytes and returns updated metadata
  v_list := public.office_admin_list_discharge_certificates(v_oa_tok, 50);
  if not exists (
    select 1 from jsonb_array_elements(v_list->'certificates') x
    where x->>'cert_id' = (v_up1->>'cert_id')
      and (x ? 'pdf_bytes') = false
      and (x ? 'pdf_base64') = false
  ) then
    raise exception 'Expected cert in OA list without raw pdf payload';
  end if;

  -- 5. Office Admin download/print returns latest PDF base64 and increments tracking revisions
  v_get := public.office_admin_get_discharge_certificate_pdf(v_oa_tok, v_up1->>'cert_id', 'print');
  if (v_get->>'pdf_base64') <> replace(v_pdf2, E'\n', '') or (v_get->>'printed_revision')::int < 2 then
    raise exception 'Expected latest PDF bytes and printed_revision tracked, got %', v_get;
  end if;

  -- 6. Changing discharge mode to transfer removes the certificate automatically via trigger
  update public.patients set discharge_mode = 'transfer' where id = v_pid;
  select count(*)::int into v_row_cnt from private.office_admin_discharge_certificates where patient_id = v_pid;
  if v_row_cnt <> 0 then
    raise exception 'Expected certificate to be removed when mode becomes transfer, found %', v_row_cnt;
  end if;
end $$;

rollback;
