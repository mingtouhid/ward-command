-- R2.0.27: Fix BDFT setup persistence under pg_safeupdate and preserve BDFT fields in ward_read_ward_state.
--
-- Root causes fixed:
-- 1. `ward_bdft_save_setup` executed `delete from public.bdft_bed_owners;` without a WHERE clause,
--    which Supabase pg_safeupdate rejected with "DELETE requires a WHERE clause" on every admin save.
-- 2. `ward_read_ward_state` omitted `bdft_batch`, `bdft_short`, and `bdft_order` from `v_residents`,
--    causing `doCloudPull` to overwrite cached resident BDFT metadata with empty values until the next BDFT pull.

create or replace function public.ward_bdft_save_setup(p_token uuid, p_people jsonb, p_owners jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public'
as $function$
declare
  a record;
  v_item jsonb;
  v_id text;
  v_bed text;
  v_res text;
  v_constraint text;
begin
  select * into a from public.bdft_actor(p_token);
  if a.actor_role not in ('admin', 'resident') then
    raise exception 'Roster setup is not available for this role';
  end if;
  if jsonb_typeof(p_people) <> 'array' or jsonb_typeof(p_owners) <> 'array' then
    raise exception 'Setup payload is invalid';
  end if;

  if a.actor_role = 'admin' then
    for v_item in select value from jsonb_array_elements(p_people) loop
      v_id := nullif(btrim(v_item->>'id'), '');
      if v_id is null then raise exception 'Resident id is required'; end if;
      if not exists (
        select 1 from public.residents r
        where r.id = v_id and lower(coalesce(r.role, '')) not in ('intern', 'consultant', 'viewer', 'office_admin', 'nurse')
      ) then
        raise exception 'Resident % cannot be on the bed roster', v_id;
      end if;
      if char_length(coalesce(v_item->>'batch', '')) > 40
         or char_length(coalesce(v_item->>'short', '')) > 16 then
        raise exception 'Batch or short name is too long';
      end if;
      update public.residents
      set bdft_batch = nullif(btrim(v_item->>'batch'), ''),
          bdft_short = nullif(btrim(v_item->>'short'), ''),
          bdft_order = nullif(v_item->>'order', '')::int
      where id = v_id;
    end loop;

    if exists (
      select 1 from public.bdft_bed_owners o
      join public.residents r on r.id = o.resident_id
      where r.active is false
        and not exists (
          select 1 from jsonb_array_elements(p_owners) x
          where x->>'bedId' = o.bed_id and x->>'residentId' = o.resident_id
        )
    ) then
      raise exception 'Disabled owners stay on their beds';
    end if;

    -- Explicit WHERE clause required by Supabase pg_safeupdate.
    delete from public.bdft_bed_owners where bed_id is not null;
    for v_item in select value from jsonb_array_elements(p_owners) loop
      v_bed := nullif(btrim(v_item->>'bedId'), '');
      v_res := nullif(btrim(v_item->>'residentId'), '');
      if v_bed is null or v_res is null then raise exception 'Bed owner is incomplete'; end if;
      if not exists (select 1 from public.beds b where b.id = v_bed and b.active is not false) then
        raise exception 'Unknown bed %', v_bed;
      end if;
      if not exists (
        select 1 from public.residents r
        where r.id = v_res and lower(coalesce(r.role, '')) not in ('intern', 'consultant', 'viewer', 'office_admin', 'nurse')
      ) then
        raise exception 'Owner % is not a resident', v_res;
      end if;
      insert into public.bdft_bed_owners(bed_id, resident_id, updated_by, updated_at)
      values (v_bed, v_res, a.actor_id, now());
    end loop;
  else
    for v_item in select value from jsonb_array_elements(p_people) loop
      v_id := nullif(btrim(v_item->>'id'), '');
      if v_id = a.actor_id then
        if char_length(coalesce(v_item->>'batch', '')) > 40
           or char_length(coalesce(v_item->>'short', '')) > 16 then
          raise exception 'Batch or short name is too long';
        end if;
        update public.residents
        set bdft_batch = nullif(btrim(v_item->>'batch'), ''),
            bdft_short = nullif(btrim(v_item->>'short'), ''),
            bdft_order = nullif(v_item->>'order', '')::int
        where id = a.actor_id;
      end if;
    end loop;

    delete from public.bdft_bed_owners where resident_id = a.actor_id;
    for v_item in select value from jsonb_array_elements(p_owners) loop
      v_bed := nullif(btrim(v_item->>'bedId'), '');
      v_res := nullif(btrim(v_item->>'residentId'), '');
      if v_res = a.actor_id and v_bed is not null then
        if not exists (select 1 from public.beds b where b.id = v_bed and b.active is not false) then
          raise exception 'Unknown bed %', v_bed;
        end if;
        insert into public.bdft_bed_owners(bed_id, resident_id, updated_by, updated_at)
        values (v_bed, a.actor_id, a.actor_id, now())
        on conflict (bed_id) do update
        set resident_id = excluded.resident_id,
            updated_by = excluded.updated_by,
            updated_at = excluded.updated_at;
      end if;
    end loop;
  end if;

  return public.ward_bdft_state(p_token);
exception
  when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'residents_active_pgt_bdft_short_unique_idx' then
      raise exception 'This BDFT short code is already assigned to another active resident'
        using errcode = '23505';
    end if;
    raise;
end;
$function$;

revoke all on function public.ward_bdft_save_setup(uuid, jsonb, jsonb) from public;
grant execute on function public.ward_bdft_save_setup(uuid, jsonb, jsonb) to anon, authenticated, service_role;

create or replace function public.ward_read_ward_state(p_session_token uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_resident_id text;
  v_unit jsonb; v_sections jsonb; v_consultants jsonb; v_residents jsonb;
  v_beds jsonb; v_patients jsonb; v_assignments jsonb; v_snapshots jsonb;
  v_orders jsonb; v_doses jsonb; v_tasks jsonb; v_handovers jsonb; v_handover_items jsonb;
  v_ect_plans jsonb; v_ect_sessions jsonb; v_events jsonb; v_obs jsonb; v_duty jsonb; v_pedits jsonb; v_mse jsonb; v_dcert jsonb; v_labs jsonb; v_vitals jsonb; v_scales jsonb; v_trefs jsonb;
begin
  select ws.resident_id into v_resident_id
  from public.ward_sessions ws
  join public.residents r on r.id=ws.resident_id and r.active=true
  where ws.token=p_session_token
    and ws.expires_at>now()
    and lower(coalesce(r.role,'')) not in ('intern','office_admin','nurse')
  limit 1;
  if v_resident_id is null then raise exception 'Invalid or expired ward session'; end if;

  select coalesce(jsonb_agg(to_jsonb(u) order by u.id), '[]'::jsonb) into v_unit from (
    select id, unit_name, created_at, updated_at from public.unit_settings) u;
  select coalesce(jsonb_agg(to_jsonb(s) order by s.sort_order, s.id), '[]'::jsonb) into v_sections from (
    select id, name, sort_order, active, created_at from public.ward_sections) s;
  select coalesce(jsonb_agg(to_jsonb(c) order by c.sort_order, c.id), '[]'::jsonb) into v_consultants from (
    select id, name, designation, active, sort_order, created_at from public.unit_consultants) c;
  select coalesce(jsonb_agg(to_jsonb(r) order by r.display_name, r.id), '[]'::jsonb) into v_residents from (
    select id, username, display_name, role, active, bdft_batch, bdft_short, bdft_order, created_at from public.residents where active=true) r;
  select coalesce(jsonb_agg(to_jsonb(b) order by b.bed_number, b.id), '[]'::jsonb) into v_beds from (
    select id, bed_number, section_id, active, current_patient_id, created_at, updated_at from public.beds) b;
  select coalesce(jsonb_agg(to_jsonb(p) order by p.admitted_at desc, p.id), '[]'::jsonb) into v_patients from (
    select id, patient_code, hospital_no, mrd_no, name, age, sex, diagnosis,
           admitted_at, active_status, created_at, updated_at, updated_by,
           reason_for_admission, referred_by, consultant_name, consultant_name_2,
           discharged_at, discharge_mode, discharge_outcome, treatment_mode,
           address, phone, secondary_dx, tertiary_dx, comorbidities, discharge_advice, discharge_meds, discharge_review, discharge_ect_sessions,
           discharge_requested_by, discharge_requester_name, admit_consultants
    from public.patients) p;
  select coalesce(jsonb_agg(to_jsonb(a) order by a.assigned_at desc, a.id), '[]'::jsonb) into v_assignments from (
    select id, patient_id, bed_id, assigned_at, released_at, assigned_by from public.patient_bed_assignments) a;
  select coalesce(jsonb_agg(to_jsonb(s) order by s.updated_at desc, s.patient_id), '[]'::jsonb) into v_snapshots from (
    select patient_id, clinical_state, risk_level, sleep_status, watch_points, current_plan, updated_by, updated_at, tags, row_version, pgt_notes from public.patient_snapshots) s;
  select coalesce(jsonb_agg(to_jsonb(o) order by o.created_at desc, o.id), '[]'::jsonb) into v_orders from (
    select id, patient_id, drug, dose, route, frequency, scheduled_time, start_date, stop_date, status, indication, created_by, created_at,
           hold_at, lineage_id, supersedes, change_note, updated_at, stopped_at from public.medication_orders) o;
  select coalesce(jsonb_agg(to_jsonb(d) order by d.scheduled_at desc, d.id), '[]'::jsonb) into v_doses from (
    select id, order_id, patient_id, scheduled_at, status, given_by, given_at, recorded_by, recorded_at, remarks from public.medication_doses) d;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc, t.id), '[]'::jsonb) into v_tasks from (
    select id, patient_id, title, detail, priority, assigned_to, status, created_by, created_at, completed_at from public.tasks) t;
  select coalesce(jsonb_agg(to_jsonb(h) order by h.created_at desc, h.id), '[]'::jsonb) into v_handovers from (
    select id, from_id, to_id, shift, target_date, status, created_at, acknowledged_by, acknowledged_at from public.handovers) h;
  select coalesce(jsonb_agg(to_jsonb(hi) order by hi.id), '[]'::jsonb) into v_handover_items from (
    select id, handover_id, patient_id, priority, problem, action_required, done from public.handover_items) hi;
  select coalesce(jsonb_agg(to_jsonb(e) order by e.created_at desc, e.id), '[]'::jsonb) into v_ect_plans from (
    select id, patient_id, indication, sessions_done, next_session_at, npo, status, created_by, created_at, updated_at from public.ect_plans) e;
  select coalesce(jsonb_agg(to_jsonb(es) order by es.session_at desc, es.session_number desc, es.id), '[]'::jsonb) into v_ect_sessions from (
    select id, plan_id, patient_id, session_number, session_at, anaesthesia, stimulus, seizure_seconds, complications, response, next_plan, recorded_by from public.ect_sessions) es;
  select coalesce(jsonb_agg(to_jsonb(al) order by al.created_at desc, al.id), '[]'::jsonb) into v_events from (
    select id, patient_id, kind, title, detail, actor_id, created_at from public.activity_log) al;
  select coalesce(jsonb_agg(to_jsonb(os) order by os.started_at desc, os.id), '[]'::jsonb) into v_obs from (
    select id, patient_id, bed_id, reason, note, started_at, started_by, ended_at, ended_by, outcome, referral_to, discharge_meds
    from public.observation_stays) os;
  select coalesce(jsonb_agg(to_jsonb(d) order by d.started_at), '[]'::jsonb) into v_duty from (
    select wd.id, wd.resident_id, r.display_name, r.username, wd.shift, wd.started_at, wd.duty_area
    from public.ward_duty wd
    join public.residents r on r.id = wd.resident_id
    where wd.ended_at is null) d;

  select coalesce(jsonb_agg(to_jsonb(pe) order by pe.edited_at desc), '[]'::jsonb) into v_pedits from (
    select e.id, e.patient_id, e.field, e.old_value, e.new_value, e.edited_by, e.edited_at, e.edit_group
    from public.patient_edits e) pe;

  select coalesce(jsonb_agg(to_jsonb(dc) order by dc.discharged_at desc, dc.id), '[]'::jsonb) into v_dcert from (
    select id, patient_id, discharged_at, discharge_mode, edits, key_drugs, version, printed_hash, print_count,
           printed_by, printed_by_name, printed_at, first_printed_at, updated_by, updated_by_name, updated_at
    from public.discharge_certificates) dc;

  select coalesce(jsonb_agg(public.ward_lab_report_json(lr.id) order by coalesce(lr.collected_at, lr.reported_at) desc, lr.id), '[]'::jsonb) into v_labs
  from public.lab_reports lr join public.patients pp on pp.id=lr.patient_id
  where (lr.deleted_at is null or lr.deleted_at > now() - interval '14 days')
    and (coalesce(lr.collected_at, lr.reported_at) > now() - interval '14 days'
         or (coalesce(pp.active_status,'admitted') <> 'discharged' and coalesce(lr.collected_at, lr.reported_at) >= pp.admitted_at - interval '2 days')
         or lr.deleted_at > now() - interval '14 days'
         or (coalesce(pp.active_status,'admitted') <> 'discharged' and greatest(lr.created_at, lr.updated_at) > now() - interval '14 days'));

  select coalesce(jsonb_agg(to_jsonb(m) order by m.created_at desc, m.id), '[]'::jsonb) into v_mse from (
    select id, patient_id, kind, admitted_at, data, high_risk, summary, created_by, created_by_name, created_at from public.mse_entries where deleted_at is null) m;

  select coalesce(jsonb_agg(to_jsonb(v) order by v.recorded_at desc, v.id), '[]'::jsonb) into v_vitals from (
    select pv.id, pv.patient_id, pv.recorded_at, pv.bp_systolic, pv.bp_diastolic, pv.pulse, pv.resp_rate, pv.spo2, pv.temp_f,
           pv.abnormal, pv.recorded_by, pv.recorded_by_name, pv.created_at
    from public.patient_vitals pv join public.patients pp on pp.id=pv.patient_id
    where pv.recorded_at > now() - interval '14 days'
       or (coalesce(pp.active_status,'admitted') <> 'discharged' and pv.recorded_at >= pp.admitted_at - interval '2 days')) v;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.rated_at desc, x.id), '[]'::jsonb) into v_scales from (
    select sa.id, sa.patient_id, sa.scale_id, sa.scale_version, sa.answers, sa.total, sa.subscores, sa.severity, sa.tone,
           sa.rated_at, sa.rated_by, sa.rated_by_name, sa.rated_by_role, sa.note, sa.informant, sa.created_at,
           sa.deleted_at, sa.deleted_by_name, sa.deleted_reason
    from public.scale_assessments sa join public.patients pp on pp.id=sa.patient_id
    where (sa.deleted_at is null or sa.deleted_at > now() - interval '14 days')
      and (sa.rated_at > now() - interval '14 days'
           or (coalesce(pp.active_status,'admitted') <> 'discharged' and sa.rated_at >= pp.admitted_at - interval '2 days')
           or sa.deleted_at > now() - interval '14 days')) x;

  select coalesce(jsonb_agg(to_jsonb(tr) order by tr.discharged_at desc, tr.id), '[]'::jsonb) into v_trefs from (
    select id, patient_id, discharged_at, receiving_department, referral_reason, referred_by, created_at
    from public.patient_transfer_referrals) tr;

  return jsonb_build_object(
    'ok', true, 'resident_id', v_resident_id,
    'unit', v_unit, 'sections', v_sections, 'consultants', v_consultants, 'residents', v_residents,
    'beds', v_beds, 'patients', v_patients, 'assignments', v_assignments, 'snapshots', v_snapshots,
    'orders', v_orders, 'doses', v_doses, 'tasks', v_tasks, 'handovers', v_handovers,
    'handover_items', v_handover_items, 'ect_plans', v_ect_plans, 'ect_sessions', v_ect_sessions,
    'events', v_events, 'observation_stays', v_obs, 'duty', v_duty, 'patient_edits', v_pedits,
    'mse_entries', v_mse, 'discharge_certificates', v_dcert, 'lab_reports', v_labs, 'vitals', v_vitals,
    'scales', v_scales, 'transfer_referrals', v_trefs
  );
end
$function$;
