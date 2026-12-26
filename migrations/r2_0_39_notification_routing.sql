-- R2.0.39: Canonical notification target_url routing and inbox read receipts.

-- 1. Roster notifications should point directly to PG Rosters vs Faculty Rosters
CREATE OR REPLACE FUNCTION private.enqueue_duty_roster_notification(
  p_actor text,
  p_roster_id uuid,
  p_roster_type text,
  p_period_start date,
  p_period_end date,
  p_version integer
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_title text;
  v_body text;
  v_scope text;
  v_target_url text;
  v_notification_id uuid;
  v_month text;
  v_period text;
BEGIN
  IF p_roster_type NOT IN ('pgt_monthly','faculty_weekly') THEN
    RAISE EXCEPTION 'Invalid roster type for notification';
  END IF;

  v_month := pg_catalog.to_char(coalesce(p_period_start, (pg_catalog.now() AT TIME ZONE 'Asia/Kolkata')::date), 'FMMonth');
  v_period := CASE
    WHEN p_period_start IS NOT NULL AND p_period_end IS NOT NULL
      THEN pg_catalog.to_char(p_period_start,'DD Mon YYYY') || ' to ' || pg_catalog.to_char(p_period_end,'DD Mon YYYY')
    WHEN p_period_start IS NOT NULL THEN pg_catalog.to_char(p_period_start,'DD Mon YYYY')
    ELSE 'the scheduled period'
  END;

  IF p_roster_type='pgt_monthly' THEN
    v_title := 'PGT Roster for ' || v_month || ' is ready';
    v_body := 'The monthly PGT duty roster for ' || v_period || ' is available.';
    v_scope := 'roster_residents';
    v_target_url := './#/pgrosters/' || p_roster_id::text;
  ELSE
    v_title := 'A new weekly roster for Faculty is ready';
    v_body := 'Faculty duty assignments for ' || v_period || ' are available.';
    v_scope := 'roster_consultants';
    v_target_url := './#/facultyrosters/' || p_roster_id::text;
  END IF;

  INSERT INTO public.notification_events(
    event_type,category,priority,actor_id,title,body,target_url,
    recipient_scope,dedupe_key,metadata
  ) VALUES (
    'roster_publish','rosters','normal',p_actor,v_title,v_body,v_target_url,
    v_scope,'roster_publish:' || p_roster_id::text,
    pg_catalog.jsonb_build_object(
      'roster_id',p_roster_id,
      'roster_type',p_roster_type,
      'roster_version',p_version,
      'period_start',p_period_start,
      'period_end',p_period_end
    )
  )
  ON CONFLICT (dedupe_key) DO UPDATE SET target_url = EXCLUDED.target_url;

  SELECT id INTO v_notification_id
  FROM public.notification_events
  WHERE dedupe_key='roster_publish:' || p_roster_id::text;

  RETURN v_notification_id;
END;
$function$;

REVOKE ALL ON FUNCTION private.enqueue_duty_roster_notification(text,uuid,text,date,date,integer) FROM PUBLIC;

-- 2. Allow canonical clinical notification target URLs in ward_create_notification_event
CREATE OR REPLACE FUNCTION public.ward_create_notification_event(
  p_session_token uuid,
  p_event_type text,
  p_category text,
  p_priority text,
  p_patient_id text DEFAULT NULL::text,
  p_task_id text DEFAULT NULL::text,
  p_handover_id text DEFAULT NULL::text,
  p_ect_plan_id text DEFAULT NULL::text,
  p_title text DEFAULT ''::text,
  p_body text DEFAULT ''::text,
  p_target_url text DEFAULT './#/home'::text,
  p_recipient_scope text DEFAULT 'active_team'::text,
  p_dedupe_key text DEFAULT NULL::text,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_resident_id text;
  v_role text;
  v_event_id uuid;
  v_dedupe_key text;
  v_task_patient text;
  v_task_assignee text;
  v_task_creator text;
  v_handover_from text;
  v_handover_to text;
  v_ect_patient text;
  v_critical_patient text;
  v_critical_creator text;
  v_critical_id text;
BEGIN
  SELECT ws.resident_id INTO v_resident_id
  FROM public.ward_sessions ws
  WHERE ws.token = p_session_token AND ws.expires_at > now();
  IF v_resident_id IS NULL THEN RAISE EXCEPTION 'Invalid or expired ward session'; END IF;

  SELECT lower(r.role) INTO v_role
  FROM public.residents r
  WHERE r.id = v_resident_id AND r.active = true;
  IF v_role IS NULL THEN RAISE EXCEPTION 'Ward resident is inactive or missing'; END IF;

  IF p_event_type NOT IN (
    'admission','discharge','transfer','handover','task','ect','critical_status_update','restrain','observation'
  ) THEN
    RAISE EXCEPTION 'Invalid notification event type';
  END IF;
  IF p_category NOT IN ('clinical','handovers','tasks','ect') THEN RAISE EXCEPTION 'Invalid notification category'; END IF;
  IF p_priority NOT IN ('normal','high') THEN RAISE EXCEPTION 'Invalid notification priority'; END IF;
  IF p_recipient_scope NOT IN ('active_team','handover','task_assignees') THEN RAISE EXCEPTION 'Invalid notification recipient scope'; END IF;
  IF p_title IS NULL OR length(trim(p_title)) = 0 OR length(p_title) > 160 THEN RAISE EXCEPTION 'Invalid notification title'; END IF;
  IF p_body IS NULL OR length(p_body) > 1000 THEN RAISE EXCEPTION 'Invalid notification body'; END IF;
  IF p_target_url IS NULL OR p_target_url !~ '^\./#/(home|patients|snap|dsummary|handover|tasks|ect|broadcast)(/[^?#]*)?$' THEN
    RAISE EXCEPTION 'Invalid notification target URL';
  END IF;
  IF p_metadata IS NULL THEN p_metadata := '{}'::jsonb; END IF;

  IF p_event_type IN ('admission','discharge','transfer','critical_status_update','restrain','observation')
     AND NOT (p_category='clinical' AND p_recipient_scope='active_team') THEN
    RAISE EXCEPTION 'Invalid clinical notification routing';
  END IF;
  IF p_event_type='handover' AND NOT (p_category='handovers' AND p_recipient_scope='handover') THEN
    RAISE EXCEPTION 'Invalid handover notification routing';
  END IF;
  IF p_event_type='task' AND NOT (p_category='tasks' AND p_recipient_scope='task_assignees') THEN
    RAISE EXCEPTION 'Invalid task notification routing';
  END IF;
  IF p_event_type='ect' AND NOT (p_category='ect' AND p_recipient_scope='active_team') THEN
    RAISE EXCEPTION 'Invalid ECT notification routing';
  END IF;

  IF p_event_type IN ('admission','discharge','transfer','ect','critical_status_update','restrain','observation')
     AND v_role NOT IN ('admin','consultant','doctor','resident','nurse') THEN
    RAISE EXCEPTION 'Not authorized to create this clinical notification';
  END IF;

  IF p_event_type IN ('admission','discharge','transfer','critical_status_update','restrain','observation') THEN
    IF p_patient_id IS NULL THEN RAISE EXCEPTION 'Patient is required for this notification'; END IF;
    PERFORM 1 FROM public.patients p WHERE p.id = p_patient_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Patient not found'; END IF;
  END IF;

  IF p_event_type IN ('admission','transfer','restrain') THEN
    PERFORM 1 FROM public.patients p WHERE p.id=p_patient_id AND p.active_status<>'discharged';
    IF NOT FOUND THEN RAISE EXCEPTION 'Notification requires an active patient'; END IF;
  END IF;

  IF p_event_type='task' THEN
    IF p_task_id IS NULL THEN RAISE EXCEPTION 'Task is required for task notification'; END IF;
    SELECT t.patient_id, t.assigned_to, t.created_by INTO v_task_patient, v_task_assignee, v_task_creator
    FROM public.tasks t WHERE t.id=p_task_id FOR UPDATE;
    IF v_task_patient IS NULL THEN RAISE EXCEPTION 'Task not found'; END IF;
    IF p_patient_id IS NOT NULL AND p_patient_id<>v_task_patient THEN RAISE EXCEPTION 'Task does not belong to patient'; END IF;
    IF v_resident_id<>coalesce(v_task_assignee,'') AND v_resident_id<>coalesce(v_task_creator,'') AND v_role NOT IN ('admin','consultant') THEN
      RAISE EXCEPTION 'Not authorized to notify about this task';
    END IF;
    IF p_metadata ? 'assigned_to' AND nullif(trim(p_metadata->>'assigned_to'),'') IS NOT NULL AND (p_metadata->>'assigned_to')<>coalesce(v_task_assignee,'') THEN
      RAISE EXCEPTION 'Task notification recipient does not match task assignment';
    END IF;
  END IF;

  IF p_event_type='handover' THEN
    IF p_handover_id IS NULL THEN RAISE EXCEPTION 'Handover is required for handover notification'; END IF;
    SELECT h.from_id, h.to_id INTO v_handover_from, v_handover_to FROM public.handovers h WHERE h.id=p_handover_id FOR UPDATE;
    IF v_handover_from IS NULL THEN RAISE EXCEPTION 'Handover not found'; END IF;
    IF v_resident_id IS DISTINCT FROM v_handover_from AND v_resident_id IS DISTINCT FROM v_handover_to AND v_role NOT IN ('admin','consultant') THEN
      RAISE EXCEPTION 'Not authorized to notify about this handover';
    END IF;
    IF p_patient_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.handover_items hi WHERE hi.handover_id=p_handover_id AND hi.patient_id=p_patient_id) THEN
      RAISE EXCEPTION 'Patient is not part of this handover';
    END IF;
  END IF;

  IF p_event_type='ect' THEN
    IF p_ect_plan_id IS NULL OR p_patient_id IS NULL THEN RAISE EXCEPTION 'ECT plan and patient are required'; END IF;
    SELECT e.patient_id INTO v_ect_patient FROM public.ect_plans e WHERE e.id=p_ect_plan_id FOR UPDATE;
    IF v_ect_patient IS NULL THEN RAISE EXCEPTION 'ECT plan not found'; END IF;
    IF v_ect_patient<>p_patient_id THEN RAISE EXCEPTION 'ECT plan does not belong to patient'; END IF;
  END IF;

  IF p_event_type='critical_status_update' THEN
    v_critical_id := nullif(trim(p_metadata->>'critical_status_update_id'),'');
    IF v_critical_id IS NULL THEN RAISE EXCEPTION 'Critical status update record is required'; END IF;
    BEGIN
      EXECUTE 'SELECT patient_id::text, created_by::text FROM public.critical_status_updates WHERE id::text=$1'
        INTO v_critical_patient, v_critical_creator USING v_critical_id;
    EXCEPTION WHEN undefined_table THEN
      RAISE EXCEPTION 'Critical status update table is missing';
    END;
    IF v_critical_patient IS NULL THEN RAISE EXCEPTION 'Critical status update not found'; END IF;
    IF v_critical_patient<>p_patient_id THEN RAISE EXCEPTION 'Critical status update does not belong to patient'; END IF;
    IF v_critical_creator<>v_resident_id THEN RAISE EXCEPTION 'Not authorized to notify this critical status update'; END IF;
  END IF;

  v_dedupe_key := nullif(trim(p_dedupe_key),'');
  IF v_dedupe_key IS NULL THEN
    v_dedupe_key := p_event_type || ':' || coalesce(p_patient_id,'') || ':' || clock_timestamp()::text;
  END IF;
  IF length(v_dedupe_key)>500 THEN RAISE EXCEPTION 'Notification dedupe key is too long'; END IF;

  INSERT INTO public.notification_events(
    event_type, category, priority, patient_id, task_id, handover_id, ect_plan_id,
    actor_id, title, body, target_url, recipient_scope, dedupe_key, metadata
  ) VALUES (
    p_event_type, p_category, p_priority, p_patient_id, p_task_id, p_handover_id, p_ect_plan_id,
    v_resident_id, trim(p_title), p_body, p_target_url, p_recipient_scope, v_dedupe_key, p_metadata
  )
  ON CONFLICT (dedupe_key) DO UPDATE SET id=public.notification_events.id
  RETURNING id INTO v_event_id;

  RETURN jsonb_build_object('ok',true,'notification_id',v_event_id,'actor_id',v_resident_id,'dedupe_key',v_dedupe_key);
END;
$function$;

REVOKE ALL ON FUNCTION public.ward_create_notification_event(uuid,text,text,text,text,text,text,text,text,text,text,text,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ward_create_notification_event(uuid,text,text,text,text,text,text,text,text,text,text,text,text,jsonb) TO anon, authenticated, service_role;

-- 3. Discharge notifications point directly to ./#/dsummary/<patient_id>
CREATE OR REPLACE FUNCTION public.ward_discharge_patient(
  p_token uuid,
  p_patient jsonb,
  p_bed_id text DEFAULT NULL::text,
  p_assignment_ids text[] DEFAULT '{}'::text[],
  p_ect_plan jsonb DEFAULT NULL::jsonb,
  p_discharge_advice text DEFAULT NULL::text,
  p_discharge_meds jsonb DEFAULT NULL::jsonb,
  p_mrd_no text DEFAULT NULL::text,
  p_discharge_review text DEFAULT NULL::text,
  p_discharge_ect_sessions integer DEFAULT NULL::integer,
  p_discharge_requested_by text[] DEFAULT NULL::text[],
  p_discharge_requester_name text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_resident_id text;
  v_role text;
  v_patient_id text;
  v_when timestamptz;
  v_existing_status text;
  v_existing_discharged_at timestamptz;
  v_existing_notification uuid;
  v_bed_patient text;
  v_bed_number text;
  v_patient_name text;
  v_old_diagnosis text;
  v_new_diagnosis text;
  v_edit_group text;
  v_notification_id uuid;
  v_dedupe text;
  v_mode text;
  v_outcome text;
  v_treatment text;
  v_mrd_old text;
  v_mrd_new text;
  v_advice text;
  v_review text;
  v_ect int;
  v_meds jsonb := '[]'::jsonb;
  v_req text[];
  v_req_name text;
begin

  select ws.resident_id,r.role
  into v_resident_id,v_role
  from ward_sessions ws
  join residents r on r.id=ws.resident_id
  where ws.token=p_token
    and ws.expires_at>now()
    and r.active=true
  for update of r;

  if v_resident_id is null then
    raise exception 'Invalid or expired ward session';
  end if;

  if lower(coalesce(v_role,'')) in ('consultant','viewer') then
    raise exception 'This role cannot perform clinical writes';
  end if;

  v_patient_id:=nullif(trim(p_patient->>'id'),'');

  if v_patient_id is null then
    raise exception 'Patient is required';
  end if;

  v_when:=coalesce(
    (p_patient->>'dischargedAt')::timestamptz,
    now()
  );

  v_mode:=coalesce(
    nullif(p_patient->>'dischargeMode',''),
    'advice'
  );

  v_outcome:=coalesce(
    nullif(p_patient->>'dischargeOutcome',''),
    'improved'
  );

  v_treatment:=nullif(
    p_patient->>'treatmentMode',
    ''
  );


  -- R1.3.120: optional advice + medications on discharge (sanitised like R1.3.116; never creates medication_orders)
  v_advice:=nullif(left(trim(coalesce(p_discharge_advice,'')),4000),'');
  v_review:=nullif(left(trim(coalesce(p_discharge_review,'')),200),'');
  if p_discharge_meds is not null and jsonb_typeof(p_discharge_meds) <> 'null' then
    if jsonb_typeof(p_discharge_meds) <> 'array' then raise exception 'Medications must be a list'; end if;
    if jsonb_array_length(p_discharge_meds) > 40 then raise exception 'Too many medications (max 40)'; end if;
    select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             'name', left(trim(m->>'name'),160),
             'dose', nullif(left(trim(coalesce(m->>'dose','')),60),''),
             'route', nullif(left(trim(coalesce(m->>'route','')),30),''),
             'frequency', nullif(left(trim(coalesce(m->>'frequency','')),240),''),
             'instructions', nullif(left(trim(coalesce(m->>'instructions','')),200),''), -- R1.3.133: taper / duration text
             'source', case when m->>'source'='ongoing' then 'ongoing' else 'new' end,
             'order_id', nullif(left(trim(coalesce(m->>'order_id','')),80),''),
             'modified', case when (m->>'modified')='true' then true else null end
           )) order by ord), '[]'::jsonb)
      into v_meds
      from jsonb_array_elements(p_discharge_meds) with ordinality as t(m, ord)
     where jsonb_typeof(m)='object' and nullif(trim(coalesce(m->>'name','')),'') is not null;
  end if;
  v_mrd_new:=nullif(left(trim(coalesce(p_mrd_no,'')),60),'');
  -- R1.3.126: who requested the discharge (On request / DAMA only). Optional on the server so
  -- older clients keep working; the R1.3.126 client requires at least one for DAMA.
  if v_mode in ('request','dama') then
    if p_discharge_requested_by is not null then
      select coalesce(array_agg(x order by array_position(array['self','father','mother','spouse','sibling','other']::text[], x)), '{}'::text[])
        into v_req
        from (select distinct lower(trim(u)) as x from unnest(p_discharge_requested_by) u where nullif(trim(u),'') is not null) q;
      if not (v_req <@ array['self','father','mother','spouse','sibling','other']::text[]) then
        raise exception 'Unknown requester';
      end if;
      if v_mode='dama' and 'self'=any(v_req) then
        raise exception 'Patient himself/herself is only for On request';
      end if;
      if cardinality(v_req)=0 then v_req:=null; end if;
    end if;
    v_req_name:=nullif(left(trim(coalesce(p_discharge_requester_name,'')),120),'');
  end if;
  -- R1.3.122: ECT sessions given this admission (only kept when ECT is part of the treatment)
  if p_discharge_ect_sessions is not null then
    if p_discharge_ect_sessions < 0 or p_discharge_ect_sessions > 99 then
      raise exception 'ECT sessions must be between 0 and 99';
    end if;
    if coalesce(v_treatment,'') ilike '%ect%' then
      v_ect:=p_discharge_ect_sessions;
    end if;
  end if;


  -- --------------------------------------------------------------------------
  -- LOCK PATIENT
  -- --------------------------------------------------------------------------

  select active_status,
         discharged_at,
         name,
         diagnosis,
         mrd_no
  into v_existing_status,
       v_existing_discharged_at,
       v_patient_name,
       v_old_diagnosis,
       v_mrd_old
  from patients
  where id=v_patient_id
  for update;

  if not found then
    raise exception 'Patient not found';
  end if;


  -- --------------------------------------------------------------------------
  -- IDEMPOTENT DISCHARGE RETRY
  -- --------------------------------------------------------------------------

  if v_existing_status='discharged' then

    if v_existing_discharged_at is not null
       and v_existing_discharged_at=v_when then

      v_dedupe:=
        'discharge:'||
        v_patient_id||
        ':'||
        v_when::text;

      select id
      into v_existing_notification
      from notification_events
      where dedupe_key=v_dedupe
      limit 1;

      return jsonb_build_object(
        'ok',true,
        'workflow','discharge',
        'patient_id',v_patient_id,
        'bed_id',p_bed_id,
        'notification_id',v_existing_notification,
        'idempotent',true
      );

    end if;

    raise exception 'Patient is already discharged';

  end if;

  -- R1.3.120: MRD No. is mandatory at discharge. Fill it here when missing (same uniqueness rules as R1.3.119).
  v_mrd_old:=nullif(trim(coalesce(v_mrd_old,'')),'');
  if v_mrd_old is null then
    if v_mrd_new is null then
      raise exception 'MRD No. is required to discharge';
    end if;
    perform public.ward_apply_patient_dx_extra(v_patient_id, jsonb_build_object('mrd_no',v_mrd_new));
    insert into public.patient_edits(patient_id, field, old_value, new_value, edited_by, edit_group)
    values(v_patient_id, 'mrd_no', null, v_mrd_new, v_resident_id,
           'dis-mrd-'||v_patient_id||'-'||extract(epoch from v_when)::bigint::text);
    insert into public.activity_log(id, patient_id, kind, title, detail, actor_id)
    values('pt-edit-dis-mrd-'||v_patient_id||'-'||extract(epoch from v_when)::bigint::text, v_patient_id, 'note',
           'Patient details edited', 'MRD No.: — → '||v_mrd_new, v_resident_id)
    on conflict (id) do nothing;
    v_mrd_old:=v_mrd_new;
  end if;

  v_new_diagnosis:=coalesce(
    nullif(trim(coalesce(p_patient->>'diagnosis','')),''),
    v_old_diagnosis
  );


  -- --------------------------------------------------------------------------
  -- LOCK / LOCATE BED
  -- --------------------------------------------------------------------------

  if p_bed_id is not null then

    select current_patient_id,bed_number
    into v_bed_patient,v_bed_number
    from beds
    where id=p_bed_id
    for update;

    if not found then
      raise exception 'Bed not found';
    end if;

    if v_bed_patient is not null
       and v_bed_patient<>v_patient_id then
      raise exception 'Selected bed does not contain this patient';
    end if;

  else

    select b.current_patient_id,
           b.bed_number,
           b.id
    into v_bed_patient,
         v_bed_number,
         p_bed_id
    from beds b
    where b.current_patient_id=v_patient_id
    order by b.id
    limit 1
    for update;

  end if;


  -- --------------------------------------------------------------------------
  -- UPDATE PATIENT
  -- --------------------------------------------------------------------------

  update patients
  set discharged_at=v_when,
      discharge_mode=v_mode,
      discharge_outcome=v_outcome,
      treatment_mode=v_treatment,
      discharge_advice=v_advice,
      discharge_review=v_review,
      discharge_ect_sessions=v_ect,
      discharge_meds=v_meds,
      discharge_requested_by=v_req,
      discharge_requester_name=v_req_name,
      diagnosis=coalesce(v_new_diagnosis, diagnosis),
      active_status='discharged',
      updated_at=now(),
      updated_by=v_resident_id
  where id=v_patient_id;


  -- --------------------------------------------------------------------------
  -- RECORD DIAGNOSIS AUDIT ENTRY WHEN UPDATED AT DISCHARGE
  -- --------------------------------------------------------------------------

  if coalesce(trim(v_new_diagnosis),'') is distinct from coalesce(trim(v_old_diagnosis),'')
     and nullif(trim(coalesce(v_new_diagnosis,'')),'') is not null then

    v_edit_group:='dis-dx-'||v_patient_id||'-'||extract(epoch from v_when)::bigint::text;

    insert into public.patient_edits(
      patient_id,
      field,
      old_value,
      new_value,
      edited_by,
      edit_group
    )
    values(
      v_patient_id,
      'diagnosis',
      v_old_diagnosis,
      v_new_diagnosis,
      v_resident_id,
      v_edit_group
    );

    insert into public.activity_log(
      id,
      patient_id,
      kind,
      title,
      detail,
      actor_id
    )
    values(
      'pt-edit-'||v_edit_group,
      v_patient_id,
      'note',
      'Patient details edited',
      'Diagnosis: '||coalesce(nullif(v_old_diagnosis,''),'—')||' → '||v_new_diagnosis,
      v_resident_id
    )
    on conflict (id) do nothing;

  end if;


  -- --------------------------------------------------------------------------
  -- RELEASE ACTIVE ASSIGNMENTS
  -- --------------------------------------------------------------------------

  update patient_bed_assignments
  set released_at=coalesce(released_at,v_when)
  where patient_id=v_patient_id
    and released_at is null;


  -- --------------------------------------------------------------------------
  -- RELEASE BED
  -- --------------------------------------------------------------------------

  if p_bed_id is not null then

    update beds
    set current_patient_id=null,
        updated_at=now()
    where id=p_bed_id
      and current_patient_id=v_patient_id;

  end if;


  -- --------------------------------------------------------------------------
  -- CANCEL ECT PLAN WHEN APPROPRIATE
  -- --------------------------------------------------------------------------

  if p_ect_plan is not null
     and v_mode<>'death' then

    update ect_plans
    set status='cancelled',
        updated_at=now()
    where id=p_ect_plan->>'id'
      and patient_id=v_patient_id;

  end if;


  -- --------------------------------------------------------------------------
  -- TRANSACTIONAL DISCHARGE NOTIFICATION
  -- --------------------------------------------------------------------------

  v_dedupe:=
    'discharge:'||
    v_patient_id||
    ':'||
    v_when::text;


  insert into notification_events(
    event_type,
    category,
    priority,
    patient_id,
    actor_id,
    title,
    body,
    target_url,
    recipient_scope,
    dedupe_key,
    metadata
  )
  values(
    'discharge',
    'clinical',
    'normal',
    v_patient_id,
    v_resident_id,
    'Patient discharged',

    coalesce(v_patient_name,'Patient')||
      ' discharged · '||
      v_mode,

    './#/dsummary/'||v_patient_id,

    'active_team',

    v_dedupe,

    jsonb_build_object(
      'bed_number',v_bed_number,
      'discharge_mode',v_mode,
      'discharge_outcome',v_outcome,
      'treatment_mode',v_treatment,
      'diagnosis',v_new_diagnosis,
      'requested_by',to_jsonb(v_req)
    )
  )
  on conflict(dedupe_key)
  do update set id=notification_events.id
  returning id into v_notification_id;


  return jsonb_build_object(
    'ok',true,
    'workflow','discharge',
    'patient_id',v_patient_id,
    'bed_id',p_bed_id,
    'notification_id',v_notification_id,
    'idempotent',false,
    'mrd_no',v_mrd_old,
    'discharge_advice',v_advice,
    'discharge_review',v_review,
    'discharge_meds',v_meds,
    'discharge_ect_sessions',v_ect,
    'discharge_requested_by',to_jsonb(v_req),
    'discharge_requester_name',v_req_name
  );

end
$function$;

REVOKE ALL ON FUNCTION public.ward_discharge_patient(uuid,jsonb,text,text[],jsonb,text,jsonb,text,text,integer,text[],text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ward_discharge_patient(uuid,jsonb,text,text[],jsonb,text,jsonb,text,text,integer,text[],text) TO anon, authenticated, service_role;

-- 4. Allow marking any inbox-visible notification as read even when no push delivery row exists
CREATE OR REPLACE FUNCTION public.ward_mark_notification_read(
  p_session_token uuid,
  p_notification_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_resident_id text;
  v_role text;
  v_count integer;
  v_visible boolean := false;
BEGIN
  SELECT ws.resident_id, lower(r.role)
    INTO v_resident_id, v_role
  FROM public.ward_sessions ws
  JOIN public.residents r ON r.id = ws.resident_id
  WHERE ws.token = p_session_token
    AND ws.expires_at > pg_catalog.now()
  LIMIT 1;

  IF v_resident_id IS NULL THEN
    RAISE EXCEPTION 'Invalid or expired ward session';
  END IF;

  IF p_notification_id IS NULL THEN
    RAISE EXCEPTION 'Notification id is required';
  END IF;

  UPDATE public.notification_deliveries
  SET read_at = coalesce(read_at, pg_catalog.now()),
      updated_at = pg_catalog.now()
  WHERE notification_id = p_notification_id
    AND resident_id = v_resident_id;

  GET DIAGNOSTICS v_count = ROW_COUNT;

  IF v_count = 0 THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.notification_events e
      WHERE e.id = p_notification_id
        AND (e.held_until IS NULL OR e.held_until < pg_catalog.now())
        AND (e.event_type IS DISTINCT FROM 'bdft' OR v_role IN ('resident','admin','sr'))
        AND (
          e.event_type IS DISTINCT FROM 'roster_publish'
          OR (
            (e.recipient_scope = 'roster_residents' AND v_role IN ('resident','admin'))
            OR (e.recipient_scope = 'roster_consultants' AND v_role = 'consultant')
          )
        )
        AND (
          (e.recipient_scope = 'active_team' AND v_role IN ('resident','consultant','admin'))
          OR (e.event_type = 'bdft' AND v_role IN ('resident','admin','sr'))
          OR e.recipient_scope IN ('roster_residents','roster_consultants')
          OR (e.recipient_scope = 'admins' AND v_role = 'admin')
          OR (
            e.event_type = 'announcement'
            AND e.recipient_scope = 'announcement_targets'
            AND coalesce(e.metadata->'target_roles', '[]'::jsonb) ? v_role
          )
          OR (
            e.recipient_scope = 'handover'
            AND EXISTS (
              SELECT 1 FROM public.handovers h
              WHERE h.id = e.handover_id
                AND (
                  (h.to_id = v_resident_id AND v_role IN ('resident','admin','consultant'))
                  OR (h.to_id IS NULL AND h.from_id <> v_resident_id AND v_role IN ('resident','admin'))
                )
            )
          )
          OR (
            e.recipient_scope = 'task_assignees'
            AND EXISTS (
              SELECT 1 FROM public.tasks t
              WHERE t.id = e.task_id AND t.assigned_to = v_resident_id
            )
          )
        )
    ) INTO v_visible;

    IF NOT v_visible THEN
      RAISE EXCEPTION 'Notification is not assigned to this resident';
    END IF;

    INSERT INTO public.notification_deliveries(
      id, notification_id, resident_id, subscription_id, fcm_token_id,
      status, attempts, read_at, created_at, updated_at
    ) VALUES (
      pg_catalog.gen_random_uuid(), p_notification_id, v_resident_id, NULL, NULL,
      'skipped', 0, pg_catalog.now(), pg_catalog.now(), pg_catalog.now()
    )
    ON CONFLICT (notification_id, resident_id)
    WHERE subscription_id IS NULL AND fcm_token_id IS NULL
    DO UPDATE SET
      read_at = coalesce(public.notification_deliveries.read_at, pg_catalog.now()),
      updated_at = pg_catalog.now();

    v_count := 1;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'ok', true,
    'notification_id', p_notification_id,
    'resident_id', v_resident_id,
    'updated', v_count
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.ward_mark_notification_read(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ward_mark_notification_read(uuid,uuid) TO anon, authenticated, service_role;

-- 5. Backfill historical target_url values for canonical routing
UPDATE public.notification_events
SET target_url = CASE
  WHEN coalesce(metadata->>'roster_type', '') = 'faculty_weekly'
    THEN './#/facultyrosters/' || (metadata->>'roster_id')
  ELSE './#/pgrosters/' || (metadata->>'roster_id')
END
WHERE event_type = 'roster_publish'
  AND metadata ? 'roster_id'
  AND target_url LIKE './#/pgts/%';

UPDATE public.notification_events
SET target_url = './#/dsummary/' || patient_id
WHERE event_type = 'discharge'
  AND patient_id IS NOT NULL
  AND target_url LIKE './#/snap/%';
