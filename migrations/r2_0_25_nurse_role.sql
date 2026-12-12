-- Ward Sync R2.0.25 — Nursing staff role (`nurse`), isolated nurse sessions,
-- read-only safety context feed, MAR audit columns, and shared medication RPCs.

-- 1. Role check constraint on residents
alter table public.residents drop constraint if exists residents_role_check;
alter table public.residents add constraint residents_role_check
  check (role = any (array['admin'::text, 'resident'::text, 'consultant'::text, 'intern'::text, 'office_admin'::text, 'nurse'::text]));

-- 2. Audit attribution columns & indexes on medication_doses
alter table public.medication_doses add column if not exists recorded_by text references public.residents(id);
alter table public.medication_doses add column if not exists recorded_at timestamptz;

create index if not exists idx_med_doses_recorded_by
  on public.medication_doses (recorded_by)
  where recorded_by is not null;

create index if not exists idx_med_doses_patient_sched
  on public.medication_doses (patient_id, scheduled_at desc);

-- 3. Isolated nurse session table (parallel to ward_intern_sessions)
create table if not exists public.ward_nurse_sessions (
  token uuid primary key default gen_random_uuid(),
  resident_id text not null references public.residents(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days')
);

create index if not exists ward_nurse_sessions_resident_idx
  on public.ward_nurse_sessions (resident_id);

alter table public.ward_nurse_sessions enable row level security;
alter table public.ward_nurse_sessions force row level security;
revoke all on table public.ward_nurse_sessions from public, anon, authenticated;
grant all on table public.ward_nurse_sessions to postgres, service_role;

-- 4. Invalidate sessions across all session tables on role switch or deactivation
create or replace function public.ward_residents_role_guard()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if (
    lower(coalesce(new.role,'')) is distinct from lower(coalesce(old.role,''))
    and (
      lower(coalesce(new.role,'')) in ('intern','office_admin','nurse')
      or lower(coalesce(old.role,'')) in ('intern','office_admin','nurse')
    )
  ) or (old.active and not new.active) then
    delete from public.ward_sessions where resident_id = new.id;
    delete from public.ward_intern_sessions where resident_id = new.id;
    delete from public.ward_nurse_sessions where resident_id = new.id;
    delete from private.office_admin_sessions where resident_id = new.id;
  end if;
  return new;
end;
$function$;

-- 5. Nurse actor & medication actor helpers
create or replace function public.ward_nurse_actor(
  p_token uuid,
  out resident_id text,
  out actor_name text
)
returns record
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  select s.resident_id, coalesce(r.display_name, r.username)
    into resident_id, actor_name
  from public.ward_nurse_sessions s
  join public.residents r
    on r.id = s.resident_id
   and r.active = true
   and lower(coalesce(r.role,'')) = 'nurse'
  where s.token = p_token
    and s.expires_at > now()
  limit 1;

  if resident_id is null then
    raise exception 'Invalid or expired ward session';
  end if;
end;
$function$;

revoke all on function public.ward_nurse_actor(uuid) from public, anon, authenticated;
grant execute on function public.ward_nurse_actor(uuid) to postgres, service_role;

create or replace function public.ward_ensure_session_writer(p_token uuid)
returns text
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_res text;
  v_role text;
begin
  select ws.resident_id, lower(coalesce(r.role,''))
    into v_res, v_role
  from public.ward_sessions ws
  join public.residents r on r.id = ws.resident_id and r.active = true
  where ws.token = p_token and ws.expires_at > now()
  limit 1;

  if v_res is null then
    raise exception 'Invalid or expired ward session';
  end if;
  if v_role in ('consultant','viewer','intern','office_admin','nurse') then
    raise exception 'This login is view-only.';
  end if;
  return v_res;
end;
$function$;

create or replace function public.ward_med_actor(p_token uuid)
returns text
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_nurse_id text;
  v_res text;
  v_role text;
begin
  begin
    select x.resident_id into v_nurse_id
    from public.ward_nurse_actor(p_token) x
    limit 1;
  exception when others then
    v_nurse_id := null;
  end;

  if v_nurse_id is not null then
    return v_nurse_id;
  end if;

  select ws.resident_id, lower(coalesce(r.role,''))
    into v_res, v_role
  from public.ward_sessions ws
  join public.residents r on r.id = ws.resident_id and r.active = true
  where ws.token = p_token and ws.expires_at > now()
  limit 1;

  if v_res is null then
    raise exception 'Invalid or expired ward session';
  end if;
  if v_role in ('consultant','viewer','intern','office_admin') then
    raise exception 'This login is view-only.';
  end if;
  return v_res;
end;
$function$;

revoke all on function public.ward_med_actor(uuid) from public, anon, authenticated;
grant execute on function public.ward_med_actor(uuid) to postgres, service_role;

-- 6. Login routing for nurse -> ward_nurse_sessions
create or replace function public.ward_login(p_username text, p_password text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'extensions'
as $function$
declare
  rec public.residents%rowtype;
  expected text;
  ok_pw boolean := false;
  tok uuid;
begin
  select * into rec
  from public.residents
  where lower(username) = lower(trim(p_username))
    and coalesce(active, true)
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'unknown_user');
  end if;

  if rec.password_hash is not null and rec.password_hash <> '' then
    ok_pw := (rec.password_hash = crypt(p_password, rec.password_hash));
  else
    select ward_password into expected
    from public.unit_settings where id = 'unit';
    if expected is null then expected := 'ward2026'; end if;
    ok_pw := (p_password is not distinct from expected);
  end if;

  if not ok_pw then
    return jsonb_build_object('ok', false, 'error', 'bad_password');
  end if;

  if lower(coalesce(rec.role,'')) = 'intern' then
    delete from public.ward_intern_sessions
    where resident_id = rec.id and expires_at <= now();
    insert into public.ward_intern_sessions(resident_id)
    values (rec.id) returning token into tok;
  elsif lower(coalesce(rec.role,'')) = 'nurse' then
    delete from public.ward_nurse_sessions
    where resident_id = rec.id and expires_at <= now();
    insert into public.ward_nurse_sessions(resident_id)
    values (rec.id) returning token into tok;
  elsif lower(coalesce(rec.role,'')) = 'office_admin' then
    delete from private.office_admin_sessions
    where resident_id = rec.id and expires_at <= now();
    insert into private.office_admin_sessions(resident_id)
    values (rec.id) returning token into tok;
  else
    insert into public.ward_sessions(resident_id, role)
    values (rec.id, rec.role) returning token into tok;
  end if;

  return jsonb_build_object(
    'ok', true,
    'token', tok,
    'resident', jsonb_build_object(
      'id', rec.id,
      'username', rec.username,
      'display_name', rec.display_name,
      'role', rec.role,
      'active', coalesce(rec.active,true)
    )
  );
end
$function$;

-- 7. Restricted read state for nursing staff (meds + read-only safety context only)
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

revoke all on function public.ward_nurse_read_state(uuid) from public;
grant execute on function public.ward_nurse_read_state(uuid) to anon, authenticated, service_role;

-- 8. Medication dose & order write RPCs (allow resident/admin + nurse via ward_med_actor)
create or replace function public.ward_record_medication_dose(p_token uuid, p_row jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_actor text;
  v_id text;
  v_order_id text;
  v_patient_id text;
  v_status text;
  v_scheduled_at timestamptz;
  v_given_at timestamptz;
  v_recorded_at timestamptz;
  v_remarks text;
begin
  v_actor := public.ward_med_actor(p_token);

  v_id := nullif(trim(p_row->>'id'), '');
  v_order_id := nullif(trim(p_row->>'order_id'), '');
  v_patient_id := nullif(trim(p_row->>'patient_id'), '');
  v_status := lower(coalesce(nullif(trim(p_row->>'status'), ''), 'pending'));
  v_remarks := nullif(left(trim(coalesce(p_row->>'remarks', '')), 300), '');

  if v_id is null or v_order_id is null or v_patient_id is null then
    raise exception 'Dose id, order id and patient id are required';
  end if;

  if v_status not in ('pending', 'given', 'held', 'refused', 'missed') then
    raise exception 'Invalid medication dose status';
  end if;

  perform 1
  from public.patients
  where id = v_patient_id
    and coalesce(active_status, 'admitted') <> 'discharged'
  for update;

  if not found then
    raise exception 'Active patient not found';
  end if;

  perform 1
  from public.medication_orders
  where id = v_order_id
    and patient_id = v_patient_id
  for update;

  if not found then
    raise exception 'Medication order does not belong to patient';
  end if;

  if exists (
    select 1
    from public.medication_doses
    where id = v_id
      and (patient_id <> v_patient_id or order_id <> v_order_id)
  ) then
    raise exception 'Dose record belongs to another order or patient';
  end if;

  begin
    v_scheduled_at := coalesce(nullif(p_row->>'scheduled_at', '')::timestamptz, now());
  exception when others then
    v_scheduled_at := now();
  end;

  v_recorded_at := now();
  if v_status = 'given' then
    begin
      v_given_at := coalesce(nullif(p_row->>'given_at', '')::timestamptz, v_recorded_at);
    exception when others then
      v_given_at := v_recorded_at;
    end;
    if v_given_at > now() then
      v_given_at := now();
    end if;
  else
    v_given_at := null;
  end if;

  insert into public.medication_doses(
    id, order_id, patient_id, scheduled_at, status,
    given_by, given_at, recorded_by, recorded_at, remarks
  )
  values (
    v_id, v_order_id, v_patient_id, v_scheduled_at, v_status,
    case when v_status = 'given' then v_actor else null end,
    v_given_at,
    v_actor,
    v_recorded_at,
    v_remarks
  )
  on conflict (id) do update set
    scheduled_at = excluded.scheduled_at,
    status = excluded.status,
    given_by = excluded.given_by,
    given_at = excluded.given_at,
    recorded_by = excluded.recorded_by,
    recorded_at = excluded.recorded_at,
    remarks = excluded.remarks;

  return jsonb_build_object(
    'ok', true,
    'dose_id', v_id,
    'patient_id', v_patient_id,
    'status', v_status,
    'given_by', case when v_status = 'given' then v_actor else null end,
    'given_at', v_given_at,
    'recorded_by', v_actor,
    'recorded_at', v_recorded_at,
    'remarks', v_remarks
  );
end;
$function$;

create or replace function public.ward_upsert_medication_order(p_token uuid, p_row jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_resident_id text;
  v_id text;
  v_patient_id text;
  v_status text;
  v_start date;
  v_stop date;
  v_stopped timestamptz;
begin
  v_resident_id := public.ward_med_actor(p_token);

  v_id := nullif(trim(p_row->>'id'),'');
  v_patient_id := nullif(trim(p_row->>'patient_id'),'');
  v_status := lower(coalesce(nullif(trim(p_row->>'status'),''),'active'));
  v_start := coalesce(nullif(p_row->>'start_date','')::date,current_date);
  v_stop := nullif(p_row->>'stop_date','')::date;
  v_stopped := nullif(p_row->>'stopped_at','')::timestamptz;
  if v_stopped > now() then v_stopped := now(); end if;

  if v_id is null then raise exception 'Medication order id is required'; end if;
  if v_patient_id is null then raise exception 'Medication patient is required'; end if;
  if v_status not in ('active','held','stopped') then raise exception 'Invalid medication order status'; end if;
  if nullif(trim(p_row->>'drug'),'') is null then raise exception 'Medication drug is required'; end if;
  if nullif(trim(p_row->>'dose'),'') is null then raise exception 'Medication dose is required'; end if;
  if nullif(trim(p_row->>'route'),'') is null then raise exception 'Medication route is required'; end if;
  if nullif(trim(p_row->>'frequency'),'') is null then raise exception 'Medication frequency is required'; end if;
  if v_stop is not null and v_stop<v_start then raise exception 'Medication stop date cannot precede start date'; end if;

  perform 1 from public.patients where id=v_patient_id and coalesce(active_status,'admitted')<>'discharged' for update;
  if not found then raise exception 'Active patient not found'; end if;

  if exists(select 1 from public.medication_orders where id=v_id and patient_id<>v_patient_id) then
    raise exception 'Medication order belongs to another patient';
  end if;

  if exists(select 1 from public.medication_orders where supersedes=v_id) then
    return jsonb_build_object('ok',true,'order_id',v_id,'patient_id',v_patient_id,'ignored','superseded');
  end if;

  insert into public.medication_orders(
    id, patient_id, drug, dose, route, frequency, scheduled_time, start_date, stop_date, stopped_at, status, hold_at, indication, created_by, created_at, updated_at
  ) values(
    v_id, v_patient_id, trim(p_row->>'drug'), trim(p_row->>'dose'), trim(p_row->>'route'), trim(p_row->>'frequency'),
    nullif(trim(p_row->>'scheduled_time'),''), v_start, v_stop, v_stopped, v_status,
    case when v_status='held' then coalesce(nullif(p_row->>'hold_at','')::timestamptz, now()) else null end,
    nullif(trim(p_row->>'indication'),''),
    v_resident_id,
    coalesce((p_row->>'created_at')::timestamptz, now()), now()
  )
  on conflict(id) do update set
    patient_id=excluded.patient_id, drug=excluded.drug, dose=excluded.dose, route=excluded.route,
    frequency=excluded.frequency, scheduled_time=excluded.scheduled_time, start_date=excluded.start_date,
    stop_date=excluded.stop_date,
    stopped_at=coalesce(public.medication_orders.stopped_at, excluded.stopped_at),
    status=excluded.status,
    hold_at=case when excluded.status='held' then coalesce(public.medication_orders.hold_at, (p_row->>'hold_at')::timestamptz, now()) else null end,
    indication=excluded.indication, updated_at=now();

  return jsonb_build_object('ok',true,'order_id',v_id,'patient_id',v_patient_id);
end;
$function$;

create or replace function public.ward_edit_med_order(
  p_token uuid,
  p_order_id text,
  p_new_id text,
  p_row jsonb,
  p_expected jsonb default null::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_res text;
  v_old public.medication_orders%rowtype;
  v_new public.medication_orders%rowtype;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_dose text; v_route text; v_freq text; v_time text; v_ind text; v_note text;
  k text;
  v_old_sum text; v_new_sum text;
begin
  v_res := public.ward_med_actor(p_token);
  p_order_id := nullif(trim(coalesce(p_order_id,'')),'');
  p_new_id := nullif(trim(coalesce(p_new_id,'')),'');
  if p_order_id is null or p_new_id is null then raise exception 'Order id and new order id are required'; end if;
  if p_new_id = p_order_id then raise exception 'New order id must differ'; end if;

  select * into v_new from public.medication_orders where id=p_new_id;
  if found then
    if v_new.supersedes = p_order_id then
      select * into v_old from public.medication_orders where id=p_order_id;
      return jsonb_build_object('ok',true,'already',true,'old',to_jsonb(v_old),'new',to_jsonb(v_new));
    end if;
    raise exception 'New order id already in use';
  end if;

  select * into v_old from public.medication_orders where id=p_order_id for update;
  if not found then raise exception 'Medication order not found'; end if;
  perform 1 from public.patients where id=v_old.patient_id and coalesce(active_status,'admitted')<>'discharged' for update;
  if not found then raise exception 'Active patient not found'; end if;
  if exists (select 1 from public.medication_orders where supersedes=p_order_id) then
    raise exception 'CONFLICT: this order was already changed by someone else';
  end if;
  if v_old.status = 'stopped' or v_old.stop_date is not null then
    raise exception 'CONFLICT: this order has been stopped';
  end if;

  if p_expected is not null then
    foreach k in array array['drug','dose','route','frequency','scheduled_time','indication','status'] loop
      if p_expected ? k and coalesce(trim(p_expected->>k),'') is distinct from coalesce(trim(to_jsonb(v_old)->>k),'') then
        raise exception 'CONFLICT: this order was changed by someone else';
      end if;
    end loop;
  end if;

  if p_row ? 'drug' and trim(coalesce(p_row->>'drug','')) <> v_old.drug then
    raise exception 'Drug name cannot be edited. Stop this order and add the new drug.';
  end if;

  v_dose  := case when p_row ? 'dose' then nullif(trim(p_row->>'dose'),'') else v_old.dose end;
  v_route := case when p_row ? 'route' then nullif(trim(p_row->>'route'),'') else v_old.route end;
  v_freq  := case when p_row ? 'frequency' then nullif(trim(p_row->>'frequency'),'') else v_old.frequency end;
  v_time  := case when p_row ? 'scheduled_time' then nullif(trim(p_row->>'scheduled_time'),'') else v_old.scheduled_time end;
  v_ind   := case when p_row ? 'indication' then nullif(trim(p_row->>'indication'),'') else v_old.indication end;
  v_note  := nullif(trim(coalesce(p_row->>'change_note','')),'');
  if v_dose is null then raise exception 'Medication dose is required'; end if;
  if v_route is null then raise exception 'Medication route is required'; end if;
  if v_freq is null then raise exception 'Medication frequency is required'; end if;

  if v_dose is not distinct from v_old.dose and v_route is not distinct from v_old.route
     and v_freq is not distinct from v_old.frequency and v_time is not distinct from v_old.scheduled_time
     and v_ind is not distinct from v_old.indication then
    raise exception 'Nothing changed';
  end if;

  update public.medication_orders
     set status='stopped', stop_date=greatest(v_today, start_date), hold_at=null, updated_at=now()
   where id=p_order_id;

  insert into public.medication_orders(
    id, patient_id, drug, dose, route, frequency, scheduled_time, start_date, stop_date, status, indication,
    created_by, created_at, hold_at, lineage_id, supersedes, change_note, updated_at
  ) values (
    p_new_id, v_old.patient_id, v_old.drug, v_dose, v_route, v_freq, v_time, v_today, null,
    case when v_old.status='held' then 'held' else 'active' end, v_ind,
    v_res, now(), case when v_old.status='held' then v_old.hold_at else null end,
    coalesce(v_old.lineage_id, v_old.id), v_old.id, v_note, now()
  ) returning * into v_new;

  if 'STAT' = any(string_to_array(upper(regexp_replace(coalesce(v_old.frequency,''),'\s','','g')),'+'))
     and 'STAT' = any(string_to_array(upper(regexp_replace(coalesce(v_freq,''),'\s','','g')),'+')) then
    update public.medication_doses set order_id=p_new_id where order_id=p_order_id and status='pending';
  end if;

  v_old_sum := v_old.dose||' '||v_old.route||' '||v_old.frequency||coalesce(' @'||v_old.scheduled_time,'');
  v_new_sum := v_dose||' '||v_route||' '||v_freq||coalesce(' @'||v_time,'');
  insert into public.activity_log(id, patient_id, kind, title, detail, actor_id)
  values ('med-edit-'||p_new_id, v_old.patient_id, 'med',
          'Changed '||v_old.drug||': '||v_old_sum||' → '||v_new_sum,
          concat_ws(' · ',
            case when v_ind is distinct from v_old.indication then 'Indication: '||coalesce(v_old.indication,'—')||' → '||coalesce(v_ind,'—') end,
            case when v_note is not null then 'Reason: '||v_note end),
          v_res)
  on conflict (id) do nothing;

  select * into v_old from public.medication_orders where id=p_order_id;
  return jsonb_build_object('ok',true,'old',to_jsonb(v_old),'new',to_jsonb(v_new));
end
$function$;

-- 9. Allow nursing medication activity logs only
create or replace function public.ward_write_activity_log(p_token uuid, p_row jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_resident_id text;
  v_role text;
  v_is_nurse boolean := false;
  v_id text;
  v_patient_id text;
  v_kind text;
  v_title text;
  v_detail text;
  v_created_at timestamptz;
begin
  select ws.resident_id, lower(coalesce(r.role, ''))
    into v_resident_id, v_role
  from public.ward_sessions ws
  join public.residents r on r.id = ws.resident_id and r.active = true
  where ws.token = p_token and ws.expires_at > now()
  limit 1;

  if v_resident_id is null then
    begin
      select x.resident_id into v_resident_id
      from public.ward_nurse_actor(p_token) x
      limit 1;
      if v_resident_id is not null then
        v_role := 'nurse';
        v_is_nurse := true;
      end if;
    exception when others then
      v_resident_id := null;
    end;
  end if;

  if v_resident_id is null then
    raise exception 'Invalid or expired ward session';
  end if;

  if not v_is_nurse and v_role in ('consultant', 'viewer', 'intern', 'office_admin', 'nurse') then
    raise exception 'This account is view-only';
  end if;

  v_id := nullif(trim(p_row->>'id'), '');
  v_patient_id := nullif(trim(p_row->>'patient_id'), '');
  v_kind := nullif(trim(p_row->>'kind'), '');
  v_title := nullif(trim(p_row->>'title'), '');
  v_detail := nullif(trim(p_row->>'detail'), '');

  if v_id is null then raise exception 'Activity log id is required'; end if;
  if v_kind is null then raise exception 'Activity log kind is required'; end if;
  if v_title is null then raise exception 'Activity log title is required'; end if;

  if v_is_nurse and v_kind <> 'med' then
    raise exception 'Nursing accounts can log medication activity only.';
  end if;

  if v_patient_id is not null then
    if v_is_nurse then
      perform 1 from public.patients where id = v_patient_id and coalesce(active_status,'admitted') <> 'discharged';
      if not found then
        raise exception 'Active patient not found';
      end if;
    else
      perform 1 from public.patients where id = v_patient_id;
      if not found then
        v_patient_id := null;
      end if;
    end if;
  end if;

  begin
    v_created_at := nullif(p_row->>'created_at', '')::timestamptz;
  exception when others then
    v_created_at := null;
  end;
  v_created_at := coalesce(v_created_at, now());

  insert into public.activity_log (
    id, patient_id, kind, title, detail, actor_id, created_at
  ) values (
    v_id, v_patient_id, v_kind, v_title, v_detail, v_resident_id, v_created_at
  )
  on conflict (id) do update set
    patient_id = excluded.patient_id,
    kind = excluded.kind,
    title = excluded.title,
    detail = excluded.detail,
    actor_id = v_resident_id,
    created_at = excluded.created_at;

  return jsonb_build_object(
    'ok', true,
    'activity_id', v_id,
    'actor_id', v_resident_id
  );
end;
$function$;

-- 10. Expose dose remarks + recorded_by/recorded_at in ward_read_ward_state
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
    select id, username, display_name, role, active, created_at from public.residents where active=true) r;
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
  select coalesce(jsonb_agg(to_jsonb(e) order by e.next_session_at desc nulls last, e.id), '[]'::jsonb) into v_ect_plans from (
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

-- 11. User management RPCs (clinical admin + Office Admin)
create or replace function public.ward_invite_user(
  p_token uuid,
  p_username text,
  p_password text,
  p_display text,
  p_role text
)
returns integer
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'extensions'
as $function$
declare
  v_admin text;
  v_user text;
  v_role text;
  v_id text;
  v_active boolean;
begin
  select a.id into v_admin
  from public.ward_sessions s
  join public.residents a on a.id = s.resident_id
  where s.token = p_token and s.expires_at > now()
    and a.role = 'admin' and a.active = true;

  if v_admin is null then
    raise exception 'Sign in again as admin' using errcode = '42501';
  end if;

  v_user := lower(trim(p_username));
  v_role := lower(trim(coalesce(p_role, 'resident')));
  if v_role not in ('admin','resident','consultant','intern','office_admin','nurse') then
    v_role := 'resident';
  end if;
  if length(v_user) < 2 then raise exception 'Username required' using errcode = '23514'; end if;
  if length(coalesce(p_password,'')) < 6 then raise exception 'Password must be at least 6 characters' using errcode = '23514'; end if;
  if length(trim(coalesce(p_display,''))) < 2 then raise exception 'Display name required' using errcode = '23514'; end if;

  select id, active into v_id, v_active
  from public.residents where lower(username) = v_user;

  if v_id is not null then
    if v_active then raise exception 'Username already exists' using errcode = '23505'; end if;
    update public.residents set
      display_name = trim(p_display),
      role = v_role,
      active = true,
      password_hash = crypt(p_password, gen_salt('bf'))
    where id = v_id;
    return 1;
  end if;

  insert into public.residents(id, username, display_name, role, active, password_hash)
  values ('r-'||substr(md5(random()::text),1,12), v_user, trim(p_display), v_role, true,
          crypt(p_password, gen_salt('bf')));
  return 1;
end;
$function$;

create or replace function public.ward_update_user(
  p_token uuid,
  p_username text,
  p_new_username text,
  p_display text,
  p_password text,
  p_role text
)
returns integer
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'extensions'
as $function$
declare
  v_admin text;
  v_admin_user text;
  v_id text;
  v_role text;
  v_new text;
  v_disp text;
begin
  select a.id, a.username into v_admin, v_admin_user
  from public.ward_sessions s
  join public.residents a on a.id = s.resident_id
  where s.token = p_token and s.expires_at > now() and a.role = 'admin' and a.active = true;

  if v_admin is null then
    raise exception 'Sign in again as admin' using errcode = '42501';
  end if;

  select id into v_id from public.residents
  where lower(username) = lower(trim(p_username));
  if v_id is null then raise exception 'User not found' using errcode = 'P0002'; end if;

  v_new := lower(trim(coalesce(p_new_username, p_username)));
  v_disp := trim(coalesce(p_display,''));
  v_role := lower(trim(coalesce(p_role,'')));

  if length(v_new) < 2 then raise exception 'Username required' using errcode = '23514'; end if;
  if length(v_disp) < 2 then raise exception 'Display name required' using errcode = '23514'; end if;

  if v_role not in ('admin','resident','consultant','intern','office_admin','nurse') then
    select role into v_role from public.residents where id = v_id;
  end if;

  if v_new <> lower(trim(p_username)) and exists (
    select 1 from public.residents where lower(username) = v_new and id <> v_id
  ) then
    raise exception 'Username already exists' using errcode = '23505';
  end if;

  if v_id = v_admin then
    v_role := 'admin';
  end if;

  update public.residents set
    username = v_new,
    display_name = v_disp,
    role = v_role,
    password_hash = case
      when length(coalesce(p_password,'')) >= 6 then crypt(p_password, gen_salt('bf'))
      else password_hash
    end
  where id = v_id;

  return 1;
end;
$function$;

create or replace function public.ward_set_role(p_token uuid, p_username text, p_role text)
returns integer
language sql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  with u as (
    update public.residents
    set role = lower(trim(p_role))
    where lower(username) = lower(trim(p_username))
      and lower(trim(p_role)) in ('admin','resident','consultant','intern','office_admin','nurse')
      and exists (
        select 1 from public.ward_sessions s
        join public.residents a on a.id = s.resident_id
        where s.token = p_token and s.expires_at > now() and a.role = 'admin'
      )
      and lower(username) <> (
        select lower(a.username)
        from public.ward_sessions s
        join public.residents a on a.id = s.resident_id
        where s.token = p_token limit 1
      )
    returning id
  )
  select count(*)::int from u;
$function$;

create or replace function public.office_admin_invite_user(
  p_token uuid,
  p_username text,
  p_password text,
  p_display text,
  p_role text,
  p_email text default null,
  p_designation text default null,
  p_short text default null,
  p_year text default null
) returns jsonb
language plpgsql
security definer
set search_path to pg_catalog, public, extensions
as $function$
declare
  v_actor text;
  v_user text;
  v_role text;
  v_id text;
  v_active boolean;
  v_existing_role text;
  v_short text;
  v_year text;
  v_constraint text;
begin
  v_actor := private.require_office_admin(p_token);
  v_user := lower(trim(p_username));
  v_role := lower(trim(coalesce(p_role,'resident')));

  if v_role not in ('resident','consultant','intern','office_admin','nurse') then
    raise exception 'Office Administration cannot assign the admin role' using errcode='42501';
  end if;
  if length(v_user)<2 then raise exception 'Username required' using errcode='23514'; end if;
  if length(coalesce(p_password,''))<6 then raise exception 'Password must be at least 6 characters' using errcode='23514'; end if;
  if length(trim(coalesce(p_display,'')))<2 then raise exception 'Display name required' using errcode='23514'; end if;

  v_short := nullif(btrim(coalesce(p_short,'')), '');
  if v_role not in ('resident','admin') then
    v_short := null;
  elsif v_short is not null and char_length(v_short) > 16 then
    raise exception 'BDFT short name must be 16 characters or fewer' using errcode='23514';
  end if;
  v_year := nullif(btrim(coalesce(p_year,'')), '');
  if v_role <> 'resident' then
    v_year := null;
  elsif v_year is not null then
    v_year := case lower(v_year)
      when '1st year' then '1st Year'
      when '2nd year' then '2nd Year'
      when '3rd year' then '3rd Year'
      else v_year
    end;
    if v_year not in ('1st Year','2nd Year','3rd Year') then
      raise exception 'Year must be 1st Year, 2nd Year, or 3rd Year' using errcode='23514';
    end if;
  end if;

  select id,active,role into v_id,v_active,v_existing_role
  from public.residents where lower(username)=v_user;

  if v_id is not null then
    if v_existing_role='admin' then
      raise exception 'Only an administrator can manage an admin account' using errcode='42501';
    end if;
    if v_active then raise exception 'Username already exists' using errcode='23505'; end if;
    update public.residents set
      display_name=trim(p_display), role=v_role, active=true,
      password_hash=crypt(p_password,gen_salt('bf')),
      email=coalesce(nullif(trim(coalesce(p_email,'')),''),email),
      designation=coalesce(nullif(trim(coalesce(p_designation,'')),''),designation),
      bdft_short=case when v_role in ('resident','admin') and p_short is not null then v_short else bdft_short end,
      bdft_batch=case when v_role='resident' and p_year is not null then v_year else bdft_batch end
    where id=v_id;
  else
    insert into public.residents(id,username,display_name,role,active,password_hash,email,designation,bdft_short,bdft_batch)
    values ('r-'||substr(md5(random()::text),1,12),v_user,trim(p_display),v_role,true,
            crypt(p_password,gen_salt('bf')),
            nullif(trim(coalesce(p_email,'')),''),
            nullif(trim(coalesce(p_designation,'')),''),
            v_short,
            v_year)
    returning id into v_id;
  end if;
  return jsonb_build_object('ok',true,'id',v_id);
exception
  when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'residents_active_pgt_bdft_short_unique_idx' then
      raise exception 'This BDFT short name is already used by another active resident or admin'
        using errcode='23505';
    end if;
    raise;
end;
$function$;

create or replace function public.office_admin_update_user(
  p_token uuid,
  p_username text,
  p_new_username text,
  p_display text,
  p_password text,
  p_role text,
  p_active boolean,
  p_email text default null,
  p_designation text default null,
  p_short text default null,
  p_year text default null
) returns jsonb
language plpgsql
security definer
set search_path to pg_catalog, public, extensions
as $function$
declare
  v_actor text;
  v_id text;
  v_old_role text;
  v_old_active boolean;
  v_new_role text;
  v_new_username text;
  v_display text;
  v_active boolean;
  v_short text;
  v_year text;
  v_constraint text;
begin
  v_actor := private.require_office_admin(p_token);

  select id,role,active into v_id,v_old_role,v_old_active
  from public.residents where lower(username)=lower(trim(p_username));
  if v_id is null then raise exception 'User not found' using errcode='P0002'; end if;
  if v_old_role='admin' then raise exception 'Only an administrator can modify an admin account' using errcode='42501'; end if;

  v_new_role := lower(trim(coalesce(p_role,v_old_role)));
  if v_new_role not in ('resident','consultant','intern','office_admin','nurse') then
    raise exception 'Office Administration cannot assign the admin role' using errcode='42501';
  end if;

  v_active := coalesce(p_active,v_old_active);
  if v_id=v_actor and (not v_active or v_new_role<>'office_admin') then
    raise exception 'You cannot deactivate or change the role of your own Office Administration account'
      using errcode='42501';
  end if;

  v_new_username := lower(trim(coalesce(p_new_username,p_username)));
  v_display := trim(coalesce(p_display,''));
  if length(v_new_username)<2 then raise exception 'Username required' using errcode='23514'; end if;
  if length(v_display)<2 then raise exception 'Display name required' using errcode='23514'; end if;
  if coalesce(p_password,'')<>'' and length(p_password)<6 then
    raise exception 'Password must be at least 6 characters' using errcode='23514';
  end if;
  if exists (select 1 from public.residents r where lower(r.username)=v_new_username and r.id<>v_id) then
    raise exception 'Username already exists' using errcode='23505';
  end if;

  v_short := nullif(btrim(coalesce(p_short,'')), '');
  if v_short is not null and char_length(v_short) > 16 then
    raise exception 'BDFT short name must be 16 characters or fewer' using errcode='23514';
  end if;
  v_year := nullif(btrim(coalesce(p_year,'')), '');
  if v_new_role <> 'resident' then
    v_year := null;
  elsif v_year is not null then
    v_year := case lower(v_year)
      when '1st year' then '1st Year'
      when '2nd year' then '2nd Year'
      when '3rd year' then '3rd Year'
      else v_year
    end;
    if v_year not in ('1st Year','2nd Year','3rd Year') then
      raise exception 'Year must be 1st Year, 2nd Year, or 3rd Year' using errcode='23514';
    end if;
  end if;

  update public.residents set
    username=v_new_username,
    display_name=v_display,
    role=v_new_role,
    active=v_active,
    password_hash=case when coalesce(p_password,'')<>'' then crypt(p_password,gen_salt('bf')) else password_hash end,
    email=case when p_email is null then email else nullif(trim(p_email),'') end,
    designation=case when p_designation is null then designation else nullif(trim(p_designation),'') end,
    bdft_short=case
      when v_new_role in ('resident','admin') and p_short is not null then v_short
      else bdft_short
    end,
    bdft_batch=case
      when v_new_role='resident' and p_year is not null then v_year
      else bdft_batch
    end
  where id=v_id;

  return jsonb_build_object('ok',true,'id',v_id,'role',v_new_role,'active',v_active);
exception
  when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'residents_active_pgt_bdft_short_unique_idx' then
      raise exception 'This BDFT short name is already used by another active resident or admin'
        using errcode='23505';
    end if;
    raise;
end;
$function$;

-- 12. Exclude nurse from BDFT, PGT directory, and handle nurse session/dose cleanup on account delete
create or replace function public.bdft_actor(p_token uuid)
returns table(actor_id text, actor_role text, actor_name text)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare v_id text; v_role text; v_name text;
begin
  select s.resident_id, lower(coalesce(r.role,'')), coalesce(r.display_name, r.username, r.id)
    into v_id, v_role, v_name
  from public.ward_sessions s
  join public.residents r on r.id = s.resident_id
  where s.token = p_token and s.expires_at > now() and r.active is not false;
  if v_id is null then raise exception 'Invalid or expired ward session'; end if;
  if v_role in ('intern','consultant','viewer','office_admin','nurse') then raise exception 'Not available for this login'; end if;
  if v_role = 'sr' then v_role := 'admin'; end if;
  if v_role <> 'admin' then v_role := 'resident'; end if;
  actor_id := v_id; actor_role := v_role; actor_name := v_name;
  return next;
end;
$function$;

create or replace function public.ward_bdft_state(p_token uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare a record; v_current text; v_archives jsonb; v_people jsonb; v_owners jsonb; v_beds jsonb;
begin
  select * into a from public.bdft_actor(p_token);
  select id into v_current from public.bdft_distributions where status = 'current';
  select coalesce(jsonb_agg(to_jsonb(x) order by x.ord, x.name, x.id), '[]'::jsonb) into v_people from (
    select r.id, coalesce(r.bdft_batch,'') as batch, coalesce(nullif(btrim(r.bdft_short),''), '') as short,
           r.active is not false as active, coalesce(r.bdft_order, 1000000) as ord,
           coalesce(r.display_name, r.username, r.id) as name
    from public.residents r
    where lower(coalesce(r.role,'')) not in ('intern','consultant','viewer','office_admin','nurse')
  ) x;
  select coalesce(jsonb_agg(jsonb_build_object('bedId', o.bed_id, 'residentId', o.resident_id) order by o.bed_id), '[]'::jsonb)
    into v_owners from public.bdft_bed_owners o;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', b.id, 'label', b.bed_number, 'occupied', nullif(b.current_patient_id,'') is not null
  ) order by b.bed_number, b.id), '[]'::jsonb) into v_beds
  from public.beds b where b.active is not false;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', d.id, 'planDate', d.plan_date, 'createdName', coalesce(r.display_name, r.username, d.created_by),
    'updatedAt', d.updated_at
  ) order by d.created_at desc), '[]'::jsonb) into v_archives
  from (
    select * from public.bdft_distributions where status = 'archived' order by created_at desc limit 7
  ) d left join public.residents r on r.id = d.created_by;
  return jsonb_build_object(
    'ok', true,
    'me', jsonb_build_object('id', a.actor_id, 'role', a.actor_role, 'name', a.actor_name, 'evening', public.bdft_on_evening(a.actor_id)),
    'people', v_people, 'owners', v_owners, 'beds', v_beds,
    'current', public.bdft_pack(v_current),
    'archives', v_archives
  );
end;
$function$;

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

    delete from public.bdft_bed_owners;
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

create or replace function public.ward_list_pgts(p_token uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_actor text;
  v_sql text;
  v_phone text;
  v_photo text;
  v_rows jsonb;
begin
  select ws.resident_id into v_actor
  from public.ward_sessions ws
  join public.residents r on r.id = ws.resident_id and r.active
  where ws.token = p_token and ws.expires_at > now()
  limit 1;
  if v_actor is null then
    raise exception 'Invalid or expired ward session';
  end if;
  v_phone := case when to_regclass('public.resident_phones') is not null
    then '(select p.phone_e164 from public.resident_phones p where p.resident_id = r.id)'
    else 'null::text' end;
  v_photo := case when to_regclass('public.ward_resident_photos') is not null
    then '(select wp.photo from public.ward_resident_photos wp where wp.resident_id = r.id)'
    else 'null::text' end;
  v_sql := 'select coalesce(jsonb_agg(jsonb_build_object('
    || '''id'', r.id, ''display_name'', coalesce(r.display_name, r.username), ''phone'', '
    || v_phone || ', ''photo'', ' || v_photo || ', ''active'', true'
    || ') order by coalesce(r.display_name, r.username)), ''[]''::jsonb) '
    || 'from public.residents r where r.active is not false '
    || 'and lower(coalesce(r.role, '''')) not in (''intern'', ''consultant'', ''office_admin'', ''nurse'')';
  execute v_sql into v_rows;
  return jsonb_build_object('ok', true, 'people', coalesce(v_rows, '[]'::jsonb));
end;
$function$;

create or replace function private.delete_resident_account(p_id text, p_actor text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  r public.residents%rowtype;
  v_block jsonb := '{}'::jsonb;
  v_counts jsonb := '{}'::jsonb;
  v_n bigint;
  c record;
  v_checks text[][] := array[
    ['public','patients','updated_by'],['public','patients','consultant_id'],['public','patients','consultant_id_2'],
    ['public','patient_bed_assignments','assigned_by'],['public','patient_snapshots','updated_by'],
    ['public','risk_assessments','updated_by'],['public','progress_notes','author_id'],
    ['public','ect_sessions','recorded_by'],['public','ect_plans','created_by'],
    ['public','medication_orders','created_by'],['public','medication_doses','given_by'],['public','medication_doses','recorded_by'],
    ['public','medication_changes','changed_by'],['public','prn_records','given_by'],
    ['public','tasks','assigned_to'],['public','tasks','created_by'],
    ['public','handovers','from_id'],['public','handovers','to_id'],['public','handovers','acknowledged_by'],
    ['public','discharge_checks','completed_by'],['public','activity_log','actor_id'],
    ['public','lab_reports','created_by'],['public','lab_reports','updated_by'],['public','lab_reports','deleted_by'],
    ['public','lab_report_edits','edited_by'],['public','mse_entries','created_by'],['public','mse_entries','deleted_by'],
    ['public','ward_broadcasts','sender_id'],['public','ward_broadcasts','deleted_by'],
    ['public','critical_status_updates','created_by'],['public','patient_edits','edited_by'],
    ['public','discharge_certificates','printed_by'],['public','discharge_certificates','updated_by'],
    ['public','discharge_edit_versions','edited_by'],['public','observation_stays','started_by'],
    ['public','observation_stays','ended_by'],['public','ward_duty','resident_id'],
    ['public','patient_advice','issued_by'],['public','patient_advice','removed_by'],
    ['public','patient_advice_acks','resident_id'],['public','patient_vitals','recorded_by'],
    ['public','scale_assessments','rated_by'],['public','scale_assessments','deleted_by'],['public','scale_assessments','restored_by'],
    ['public','admission_undo','admitted_by'],['public','admission_undo','resolved_by'],
    ['public','discharge_review_overrides','resident_id'],['public','ect_schedule_completions','completed_by'],
    ['public','ect_schedule_completions','undone_by'],['public','intern_assignments','assigned_by'],
    ['public','intern_assignments','completed_by'],['public','patients','referred_by'],
    ['public','ward_se_logs','recorded_by'],['public','ward_backups','created_by'],
    ['public','bdft_rows','owner_id'],['public','bdft_distributions','created_by'],
    ['public','bdft_distributions','updated_by'],['public','bdft_distributions','replaced_by'],
    ['public','resident_phone_audit','actor_id'],
    ['private','duty_rosters','created_by'],['private','duty_rosters','updated_by'],
    ['private','duty_rosters','reviewed_by'],['private','duty_rosters','published_by'],
    ['private','office_admin_pgt_group_members','resident_id'],['private','office_admin_pgt_group_sets','created_by']
  ];
  i int;
begin
  select * into r from public.residents where id = p_id for update;
  if r.id is null then raise exception 'User not found' using errcode='P0002'; end if;
  if r.role = 'admin' then raise exception 'Admin accounts cannot be deleted here' using errcode='42501'; end if;
  if r.active then raise exception 'Deactivate the account before deleting it' using errcode='42501'; end if;
  if r.id = p_actor then raise exception 'You cannot delete your own account' using errcode='42501'; end if;

  for i in 1 .. array_length(v_checks,1) loop
    execute format('select count(*) from %I.%I where %I = $1', v_checks[i][1], v_checks[i][2], v_checks[i][3])
      into v_n using r.id;
    if v_n > 0 then v_block := v_block || jsonb_build_object(v_checks[i][2]||'.'||v_checks[i][3], v_n); end if;
  end loop;
  select count(*) into v_n from public.patients where r.id = any(discharge_requested_by);
  if v_n > 0 then v_block := v_block || jsonb_build_object('patients.discharge_requested_by', v_n); end if;
  select count(*) into v_n from private.duty_rosters where content::text like '%"'||r.id||'"%';
  if v_n > 0 then v_block := v_block || jsonb_build_object('duty_rosters.content', v_n); end if;
  select count(*) into v_n from private.office_admin_pgt_group_sets where groups::text like '%"'||r.id||'"%';
  if v_n > 0 then v_block := v_block || jsonb_build_object('pgt_group_sets.groups', v_n); end if;

  if v_block <> '{}'::jsonb then
    raise exception 'This account has clinical or roster records and cannot be deleted; keep it deactivated'
      using errcode='23503', detail = v_block::text;
  end if;

  delete from public.ward_sessions where resident_id = r.id;            get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('ward_sessions', v_n);
  delete from public.ward_intern_sessions where resident_id = r.id;     get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('ward_intern_sessions', v_n);
  delete from public.ward_nurse_sessions where resident_id = r.id;      get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('ward_nurse_sessions', v_n);
  delete from private.office_admin_sessions where resident_id = r.id;   get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('office_admin_sessions', v_n);
  delete from public.push_subscriptions where resident_id = r.id;       get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('push_subscriptions', v_n);
  delete from public.fcm_device_tokens where resident_id = r.id;        get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('fcm_device_tokens', v_n);
  delete from public.notification_preferences where resident_id = r.id; get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('notification_preferences', v_n);
  delete from public.notification_deliveries where resident_id = r.id;  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('notification_deliveries', v_n);
  delete from public.ward_broadcast_reads where resident_id = r.id;     get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('ward_broadcast_reads', v_n);
  delete from public.ward_resident_photos where resident_id = r.id;     get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('ward_resident_photos', v_n);
  delete from public.resident_phones where resident_id = r.id;          get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('resident_phones', v_n);
  delete from public.resident_phone_audit where resident_id = r.id;     get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('resident_phone_audit', v_n);
  delete from public.consultant_name_map where resident_id = r.id;      get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('consultant_name_map', v_n);
  delete from public.bdft_bed_owners where resident_id = r.id;          get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('bdft_bed_owners', v_n);
  update public.bdft_bed_owners set updated_by = null where updated_by = r.id;
  update public.bdft_distributions set absent_ids = array_remove(absent_ids, r.id) where r.id = any(absent_ids);
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('bdft_distributions.absent_ids', v_n);

  insert into private.deleted_accounts_archive(id,username,display_name,role,designation,email,
      bdft_batch,bdft_short,bdft_order,created_at,deleted_by,cleanup)
  values (r.id,r.username,r.display_name,r.role,r.designation,r.email,
      r.bdft_batch,r.bdft_short,r.bdft_order,r.created_at,p_actor,v_counts)
  on conflict (id) do update set deleted_at = now(), deleted_by = excluded.deleted_by, cleanup = excluded.cleanup;

  delete from public.residents where id = r.id;
  return jsonb_build_object('ok', true, 'id', r.id, 'username', r.username, 'removed', v_counts);
end;
$function$;

notify pgrst, 'reload schema';
