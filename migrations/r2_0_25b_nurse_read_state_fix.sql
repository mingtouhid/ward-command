-- Fix ordering column on ect_plans subquery inside ward_nurse_read_state
create or replace function public.ward_nurse_read_state(p_token uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  a record;
  v_me jsonb;
  v_unit jsonb;
  v_sections jsonb;
  v_residents jsonb;
  v_beds jsonb;
  v_patients jsonb;
  v_safety_tags jsonb;
  v_ect_plans jsonb;
  v_vitals jsonb;
  v_orders jsonb;
  v_doses jsonb;
  v_events jsonb;
begin
  select * into a from public.ward_nurse_actor(p_token);

  select to_jsonb(x) into v_me
  from (
    select id, username, display_name, role, active
    from public.residents
    where id = a.resident_id
  ) x;

  select coalesce(jsonb_agg(to_jsonb(u) order by u.id), '[]'::jsonb) into v_unit
  from (
    select id, unit_name
    from public.unit_settings
  ) u;

  select coalesce(jsonb_agg(to_jsonb(s) order by s.sort_order, s.id), '[]'::jsonb) into v_sections
  from (
    select id, name, sort_order, active
    from public.ward_sections
  ) s;

  select coalesce(jsonb_agg(to_jsonb(r) order by r.display_name, r.id), '[]'::jsonb) into v_residents
  from (
    select id, coalesce(display_name, username) as display_name, role, active
    from public.residents
    where active = true
  ) r;

  select coalesce(jsonb_agg(to_jsonb(b) order by b.bed_number, b.id), '[]'::jsonb) into v_beds
  from (
    select b.id, b.bed_number, b.section_id, b.active, b.current_patient_id
    from public.beds b
  ) b;

  select coalesce(jsonb_agg(to_jsonb(p) order by p.admitted_at desc, p.id), '[]'::jsonb) into v_patients
  from (
    select id, patient_code, hospital_no, mrd_no, name, age, sex, diagnosis,
           admitted_at, active_status
    from public.patients
    where coalesce(active_status, 'admitted') <> 'discharged'
  ) p;

  select coalesce(jsonb_agg(to_jsonb(st) order by st.patient_id), '[]'::jsonb) into v_safety_tags
  from (
    select ps.patient_id,
           coalesce(ps.tags, '{}'::text[]) as tags,
           coalesce(ps.risk_level, 'low') as risk_level
    from public.patient_snapshots ps
    join public.patients p
      on p.id = ps.patient_id
     and coalesce(p.active_status, 'admitted') <> 'discharged'
  ) st;

  select coalesce(jsonb_agg(to_jsonb(e) order by e.next_session_at desc nulls last, e.id), '[]'::jsonb) into v_ect_plans
  from (
    select ep.id, ep.patient_id, ep.next_session_at, ep.npo, ep.status
    from public.ect_plans ep
    join public.patients p
      on p.id = ep.patient_id
     and coalesce(p.active_status, 'admitted') <> 'discharged'
    where coalesce(ep.status, 'planned') = 'planned'
  ) e;

  select coalesce(jsonb_agg(to_jsonb(v) order by v.recorded_at desc, v.id), '[]'::jsonb) into v_vitals
  from (
    select pv.id, pv.patient_id, pv.recorded_at, pv.bp_systolic, pv.bp_diastolic,
           pv.pulse, pv.resp_rate, pv.spo2, pv.temp_f, pv.abnormal,
           pv.recorded_by, pv.recorded_by_name, pv.created_at
    from public.patient_vitals pv
    join public.patients p
      on p.id = pv.patient_id
     and coalesce(p.active_status, 'admitted') <> 'discharged'
    where pv.recorded_at >= least(p.admitted_at, now()) - interval '2 days'
      and pv.recorded_at > now() - interval '30 days'
  ) v;

  select coalesce(jsonb_agg(to_jsonb(o) order by o.created_at desc, o.id), '[]'::jsonb) into v_orders
  from (
    select mo.id, mo.patient_id, mo.drug, mo.dose, mo.route, mo.frequency,
           mo.scheduled_time, mo.start_date, mo.stop_date, mo.status, mo.indication,
           mo.created_by, mo.created_at, mo.hold_at, mo.lineage_id, mo.supersedes,
           mo.change_note, mo.updated_at, mo.stopped_at
    from public.medication_orders mo
    join public.patients p
      on p.id = mo.patient_id
     and coalesce(p.active_status, 'admitted') <> 'discharged'
  ) o;

  select coalesce(jsonb_agg(to_jsonb(d) order by d.scheduled_at desc, d.id), '[]'::jsonb) into v_doses
  from (
    select md.id, md.order_id, md.patient_id, md.scheduled_at, md.status,
           md.given_by, md.given_at, md.recorded_by, md.recorded_at, md.remarks
    from public.medication_doses md
    join public.patients p
      on p.id = md.patient_id
     and coalesce(p.active_status, 'admitted') <> 'discharged'
    where md.scheduled_at >= least(p.admitted_at, now()) - interval '2 days'
      and md.scheduled_at > now() - interval '30 days'
  ) d;

  select coalesce(jsonb_agg(to_jsonb(al) order by al.created_at desc, al.id), '[]'::jsonb) into v_events
  from (
    select a2.id, a2.patient_id, a2.kind, a2.title, a2.detail, a2.actor_id, a2.created_at
    from public.activity_log a2
    join public.patients p
      on p.id = a2.patient_id
     and coalesce(p.active_status, 'admitted') <> 'discharged'
    where a2.kind = 'med'
      and a2.created_at > now() - interval '14 days'
  ) al;

  return jsonb_build_object(
    'ok', true,
    'role', 'nurse',
    'me', v_me,
    'unit', v_unit,
    'sections', v_sections,
    'residents', v_residents,
    'beds', v_beds,
    'patients', v_patients,
    'safety_tags', v_safety_tags,
    'ect_plans', v_ect_plans,
    'vitals', v_vitals,
    'orders', v_orders,
    'doses', v_doses,
    'events', v_events,
    'server_time', now()
  );
end;
$function$;
