-- R2.0.20: duty-roster current status follows the inclusive date range.
-- Clear the prior current row before setting the replacement. A single UPDATE
-- can violate duty_rosters_one_current_per_type while changing current rows.

CREATE OR REPLACE FUNCTION private.refresh_duty_roster_current(p_roster_type text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $function$
DECLARE
  v_today date := (pg_catalog.now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_type text;
  v_due uuid;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('duty-roster-effective-activation')
  );

  FOR v_type IN
    SELECT DISTINCT d.roster_type
    FROM private.duty_rosters d
    WHERE p_roster_type IS NULL OR d.roster_type = p_roster_type
  LOOP
    v_due := NULL;

    SELECT d.id INTO v_due
    FROM private.duty_rosters d
    WHERE d.roster_type = v_type
      AND d.status = 'published'
      AND d.period_start IS NOT NULL
      AND d.period_start <= v_today
      AND COALESCE(d.period_end, d.period_start) >= v_today
    ORDER BY d.period_start DESC,
             d.published_at DESC NULLS LAST,
             d.version DESC,
             d.id DESC
    LIMIT 1;

    UPDATE private.duty_rosters
    SET is_current = false, updated_at = pg_catalog.now()
    WHERE roster_type = v_type
      AND status = 'published'
      AND is_current IS TRUE
      AND id IS DISTINCT FROM v_due;

    IF v_due IS NOT NULL THEN
      UPDATE private.duty_rosters
      SET is_current = true, updated_at = pg_catalog.now()
      WHERE id = v_due
        AND status = 'published'
        AND is_current IS DISTINCT FROM true;
    END IF;
  END LOOP;
END;
$function$;

REVOKE ALL ON FUNCTION private.refresh_duty_roster_current(text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.ward_list_published_rosters(
  p_session_token uuid,
  p_roster_type text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_role text;
  v_today date;
  v_month_start date;
  v_history_start date;
  v_future_end date;
  v_rows jsonb;
BEGIN
  SELECT lower(r.role) INTO v_role
  FROM public.ward_sessions s
  JOIN public.residents r ON r.id = s.resident_id AND r.active = true
  WHERE s.token = p_session_token
    AND s.expires_at > pg_catalog.now()
  LIMIT 1;

  IF v_role IS NULL OR v_role NOT IN ('admin', 'resident', 'consultant') THEN
    RAISE EXCEPTION 'Resident or consultant session required' USING errcode = '42501';
  END IF;
  IF p_roster_type IS NOT NULL
     AND p_roster_type NOT IN ('pgt_monthly', 'faculty_weekly') THEN
    RAISE EXCEPTION 'Invalid roster type';
  END IF;

  v_today := (pg_catalog.now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_month_start := pg_catalog.date_trunc('month', v_today::timestamp)::date;
  v_history_start := (v_month_start - interval '2 months')::date;
  v_future_end := (v_month_start + interval '13 months')::date;

  PERFORM private.refresh_duty_roster_current(p_roster_type);

  WITH eligible AS (
    SELECT DISTINCT ON (d.roster_type, d.period_start)
      d.id, d.roster_type, d.period_start, d.period_end, d.title,
      d.reference_number, d.issue_date, d.content, d.version,
      d.published_at, d.is_current
    FROM private.duty_rosters d
    WHERE d.status = 'published'
      AND d.period_start IS NOT NULL
      AND COALESCE(d.period_end, d.period_start) >= v_history_start
      AND d.period_start < v_future_end
      AND (p_roster_type IS NULL OR d.roster_type = p_roster_type)
    ORDER BY d.roster_type, d.period_start,
             d.published_at DESC NULLS LAST, d.version DESC, d.id DESC
  )
  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', e.id, 'roster_type', e.roster_type,
        'period_start', e.period_start, 'period_end', e.period_end,
        'title', e.title, 'reference_number', e.reference_number,
        'issue_date', e.issue_date, 'content', e.content,
        'version', e.version, 'published_at', e.published_at,
        'is_current', e.is_current,
        'is_upcoming', (e.period_start > v_today)
      )
      ORDER BY e.period_start DESC, e.roster_type
    ),
    '[]'::jsonb
  ) INTO v_rows
  FROM eligible e;

  RETURN pg_catalog.jsonb_build_object('ok', true, 'rosters', v_rows);
END;
$function$;

REVOKE ALL ON FUNCTION public.ward_list_published_rosters(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ward_list_published_rosters(uuid, text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.office_admin_list_rosters(
  p_token uuid,
  p_roster_type text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor text;
  v_rows jsonb;
BEGIN
  v_actor := private.require_office_admin(p_token);
  IF p_roster_type IS NOT NULL
     AND p_roster_type NOT IN ('pgt_monthly', 'faculty_weekly') THEN
    RAISE EXCEPTION 'Invalid roster type';
  END IF;

  PERFORM private.refresh_duty_roster_current(p_roster_type);

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', r.id, 'roster_type', r.roster_type,
        'period_start', r.period_start, 'period_end', r.period_end,
        'title', r.title, 'reference_number', r.reference_number,
        'issue_date', r.issue_date, 'status', r.status,
        'version', r.version, 'revision_of', r.revision_of,
        'is_current', r.is_current, 'created_by', r.created_by,
        'updated_by', r.updated_by, 'reviewed_by', r.reviewed_by,
        'reviewed_at', r.reviewed_at, 'published_by', r.published_by,
        'published_at', r.published_at, 'created_at', r.created_at,
        'updated_at', r.updated_at
      )
      ORDER BY r.roster_type, r.version DESC
    ),
    '[]'::jsonb
  ) INTO v_rows
  FROM private.duty_rosters r
  WHERE p_roster_type IS NULL OR r.roster_type = p_roster_type;

  RETURN pg_catalog.jsonb_build_object('ok', true, 'rosters', v_rows);
END;
$function$;

REVOKE ALL ON FUNCTION public.office_admin_list_rosters(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.office_admin_list_rosters(uuid, text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.office_admin_publish_roster(p_token uuid, p_roster_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor text;
  v_roster private.duty_rosters%rowtype;
  v_is_current boolean;
  v_today date;
  v_content jsonb;
  v_notification_id uuid;
BEGIN
  v_actor := private.require_office_admin(p_token);
  v_today := (pg_catalog.now() AT TIME ZONE 'Asia/Kolkata')::date;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('duty-roster-effective-activation'));

  SELECT * INTO v_roster
  FROM private.duty_rosters
  WHERE id = p_roster_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'Roster not found' USING errcode = 'P0002'; END IF;
  IF v_roster.status NOT IN ('draft', 'review') THEN
    RAISE EXCEPTION 'Only a draft or ready roster can be finalised';
  END IF;
  IF NULLIF(pg_catalog.btrim(v_roster.title), '') IS NULL
     OR v_roster.period_start IS NULL OR v_roster.period_end IS NULL THEN
    RAISE EXCEPTION 'Roster title and date range are required before publishing';
  END IF;
  IF v_roster.period_end < v_roster.period_start THEN
    RAISE EXCEPTION 'Roster end date cannot precede start date';
  END IF;

  v_content := v_roster.content;
  IF v_roster.roster_type = 'pgt_monthly' THEN
    v_content := pg_catalog.jsonb_set(
      v_content, '{groups}',
      private.pgt_snapshot_groups(coalesce(v_content->'groups', '[]'::jsonb)), true
    );
  END IF;

  UPDATE private.duty_rosters
  SET status = 'published', is_current = false, content = v_content,
      published_by = v_actor, published_at = pg_catalog.now(),
      updated_by = v_actor, updated_at = pg_catalog.now()
  WHERE id = p_roster_id;

  PERFORM private.refresh_duty_roster_current(v_roster.roster_type);
  SELECT r.is_current INTO v_is_current
  FROM private.duty_rosters r WHERE r.id = p_roster_id;

  v_notification_id := private.enqueue_duty_roster_notification(
    v_actor, v_roster.id, v_roster.roster_type,
    v_roster.period_start, v_roster.period_end, v_roster.version
  );

  RETURN pg_catalog.jsonb_build_object(
    'ok', true, 'id', p_roster_id, 'status', 'published',
    'is_current', coalesce(v_is_current, false),
    'scheduled', (v_roster.period_start > v_today),
    'notification_id', v_notification_id
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.office_admin_publish_roster(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.office_admin_publish_roster(uuid, uuid) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.office_admin_revoke_published_roster(p_token uuid, p_roster_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor text;
  v_roster private.duty_rosters%rowtype;
  v_fallback uuid;
BEGIN
  v_actor := private.require_office_admin(p_token);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('duty-roster-effective-activation'));

  SELECT * INTO v_roster
  FROM private.duty_rosters WHERE id = p_roster_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Roster not found' USING errcode = 'P0002'; END IF;
  IF v_roster.status <> 'published' THEN
    RAISE EXCEPTION 'Only a published roster can be revoked';
  END IF;

  UPDATE private.duty_rosters
  SET status = 'revoked', is_current = false,
      updated_by = v_actor, updated_at = pg_catalog.now()
  WHERE id = p_roster_id;

  PERFORM private.refresh_duty_roster_current(v_roster.roster_type);
  SELECT r.id INTO v_fallback
  FROM private.duty_rosters r
  WHERE r.roster_type = v_roster.roster_type
    AND r.status = 'published' AND r.is_current IS TRUE
  LIMIT 1;

  RETURN pg_catalog.jsonb_build_object(
    'ok', true, 'id', p_roster_id, 'status', 'revoked',
    'replacement_id', v_fallback
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.office_admin_revoke_published_roster(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.office_admin_revoke_published_roster(uuid, uuid) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.office_admin_rollback_published_roster(p_token uuid, p_roster_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor text;
  v_current private.duty_rosters%rowtype;
  v_source private.duty_rosters%rowtype;
  v_new_id uuid;
  v_version integer;
  v_is_current boolean;
  v_notification_id uuid;
BEGIN
  v_actor := private.require_office_admin(p_token);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('duty-roster-effective-activation'));

  SELECT * INTO v_current
  FROM private.duty_rosters WHERE id = p_roster_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Roster not found' USING errcode = 'P0002'; END IF;
  IF v_current.status <> 'published' OR NOT v_current.is_current THEN
    RAISE EXCEPTION 'Only the active published roster can be rolled back';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('duty-roster:' || v_current.roster_type)
  );

  WITH RECURSIVE ancestors(id, revision_of, depth) AS (
    SELECT r.id, r.revision_of, 0
    FROM private.duty_rosters r WHERE r.id = p_roster_id
    UNION ALL
    SELECT parent.id, parent.revision_of, a.depth + 1
    FROM ancestors a
    JOIN private.duty_rosters parent ON parent.id = a.revision_of
    WHERE a.depth < 50
  )
  SELECT r.* INTO v_source
  FROM ancestors a
  JOIN private.duty_rosters r ON r.id = a.id
  WHERE a.depth > 0 AND r.status = 'published'
    AND r.roster_type = v_current.roster_type
    AND r.period_start IS NOT DISTINCT FROM v_current.period_start
    AND r.period_end IS NOT DISTINCT FROM v_current.period_end
  ORDER BY a.depth ASC
  LIMIT 1;

  IF v_source.id IS NULL THEN
    SELECT r.* INTO v_source
    FROM private.duty_rosters r
    WHERE r.id <> p_roster_id AND r.status = 'published'
      AND r.roster_type = v_current.roster_type
      AND r.period_start IS NOT DISTINCT FROM v_current.period_start
      AND r.period_end IS NOT DISTINCT FROM v_current.period_end
      AND r.version < v_current.version
    ORDER BY r.version DESC, r.published_at DESC NULLS LAST
    LIMIT 1;
  END IF;

  IF v_source.id IS NULL THEN
    RAISE EXCEPTION 'No earlier published version is available for this roster';
  END IF;

  SELECT coalesce(max(r.version), 0) + 1 INTO v_version
  FROM private.duty_rosters r
  WHERE r.roster_type = v_current.roster_type;

  INSERT INTO private.duty_rosters(
    roster_type, period_start, period_end, title, reference_number, issue_date,
    content, status, version, revision_of, is_current, created_by, updated_by,
    published_by, published_at
  ) VALUES (
    v_source.roster_type, v_source.period_start, v_source.period_end, v_source.title,
    v_source.reference_number, v_source.issue_date, v_source.content,
    'published', v_version, v_source.id, false,
    v_actor, v_actor, v_actor, pg_catalog.now()
  )
  RETURNING id INTO v_new_id;

  PERFORM private.refresh_duty_roster_current(v_current.roster_type);
  SELECT r.is_current INTO v_is_current
  FROM private.duty_rosters r WHERE r.id = v_new_id;

  v_notification_id := private.enqueue_duty_roster_notification(
    v_actor, v_new_id, v_source.roster_type,
    v_source.period_start, v_source.period_end, v_version
  );

  RETURN pg_catalog.jsonb_build_object(
    'ok', true, 'id', v_new_id, 'status', 'published',
    'version', v_version, 'rollback_source_id', v_source.id,
    'is_current', coalesce(v_is_current, false),
    'notification_id', v_notification_id
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.office_admin_rollback_published_roster(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.office_admin_rollback_published_roster(uuid, uuid) TO anon, authenticated;

COMMENT ON FUNCTION private.refresh_duty_roster_current(text) IS
  'Reconciles exactly one current published roster per type using the inclusive Asia/Kolkata date range; clears expired and future records before selecting the active record.';
