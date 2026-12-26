-- Verification checks for r2_0_39_notification_routing.sql
do $$
declare
  v_roster_fn text;
  v_create_fn text;
  v_dis_fn text;
  v_read_fn text;
  v_stale_pgts int;
  v_stale_dis int;
begin
  select pg_get_functiondef('private.enqueue_duty_roster_notification(text,uuid,text,date,date,integer)'::regprocedure) into v_roster_fn;
  select pg_get_functiondef('public.ward_create_notification_event(uuid,text,text,text,text,text,text,text,text,text,text,text,text,jsonb)'::regprocedure) into v_create_fn;
  select pg_get_functiondef('public.ward_discharge_patient(uuid,jsonb,text,text[],jsonb,text,jsonb,text,text,integer,text[],text)'::regprocedure) into v_dis_fn;
  select pg_get_functiondef('public.ward_mark_notification_read(uuid,uuid)'::regprocedure) into v_read_fn;

  if position('./#/pgrosters/' in v_roster_fn) = 0 or position('./#/facultyrosters/' in v_roster_fn) = 0 then
    raise exception 'enqueue_duty_roster_notification must route to pgrosters / facultyrosters';
  end if;
  if position('dsummary' in v_create_fn) = 0 then
    raise exception 'ward_create_notification_event must accept canonical dsummary target_url';
  end if;
  if position('./#/dsummary/' in v_dis_fn) = 0 then
    raise exception 'ward_discharge_patient must write ./#/dsummary/ target_url';
  end if;
  if position('notification_events' in v_read_fn) = 0 then
    raise exception 'ward_mark_notification_read must handle inbox-visible events without prior deliveries';
  end if;

  select count(*) into v_stale_pgts
  from public.notification_events
  where event_type = 'roster_publish' and target_url like './#/pgts/%';
  if v_stale_pgts > 0 then
    raise exception 'Expected zero stale ./#/pgts/ roster_publish events, found %', v_stale_pgts;
  end if;

  select count(*) into v_stale_dis
  from public.notification_events
  where event_type = 'discharge' and patient_id is not null and target_url like './#/snap/%';
  if v_stale_dis > 0 then
    raise exception 'Expected zero stale ./#/snap/ discharge events, found %', v_stale_dis;
  end if;
end;
$$;
