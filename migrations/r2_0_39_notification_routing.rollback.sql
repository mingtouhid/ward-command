-- Rollback for R2.0.39 notification routing adjustments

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
  ELSE
    v_title := 'A new weekly roster for Faculty is ready';
    v_body := 'Faculty duty assignments for ' || v_period || ' are available.';
    v_scope := 'roster_consultants';
  END IF;

  INSERT INTO public.notification_events(
    event_type,category,priority,actor_id,title,body,target_url,
    recipient_scope,dedupe_key,metadata
  ) VALUES (
    'roster_publish','rosters','normal',p_actor,v_title,v_body,'./#/pgts/' || p_roster_id::text,
    v_scope,'roster_publish:' || p_roster_id::text,
    pg_catalog.jsonb_build_object(
      'roster_id',p_roster_id,
      'roster_type',p_roster_type,
      'roster_version',p_version,
      'period_start',p_period_start,
      'period_end',p_period_end
    )
  )
  ON CONFLICT (dedupe_key) DO NOTHING;

  SELECT id INTO v_notification_id
  FROM public.notification_events
  WHERE dedupe_key='roster_publish:' || p_roster_id::text;

  RETURN v_notification_id;
END;
$function$;

REVOKE ALL ON FUNCTION private.enqueue_duty_roster_notification(text,uuid,text,date,date,integer) FROM PUBLIC;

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
  v_count integer;
BEGIN
  SELECT resident_id
  INTO v_resident_id
  FROM public.ward_sessions
  WHERE token=p_session_token
    AND expires_at>now();

  IF v_resident_id IS NULL THEN
    RAISE EXCEPTION 'Invalid or expired ward session';
  END IF;

  IF p_notification_id IS NULL THEN
    RAISE EXCEPTION 'Notification id is required';
  END IF;

  UPDATE public.notification_deliveries
  SET read_at=coalesce(read_at,now()),
      updated_at=now()
  WHERE notification_id=p_notification_id
    AND resident_id=v_resident_id;

  GET DIAGNOSTICS v_count=ROW_COUNT;

  IF v_count=0 THEN
    RAISE EXCEPTION 'Notification is not assigned to this resident';
  END IF;

  RETURN jsonb_build_object(
    'ok',true,
    'notification_id',p_notification_id,
    'resident_id',v_resident_id,
    'updated',v_count
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.ward_mark_notification_read(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ward_mark_notification_read(uuid,uuid) TO anon, authenticated, service_role;
