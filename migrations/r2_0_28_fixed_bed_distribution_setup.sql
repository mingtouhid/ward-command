-- R2.0.33 / r2_0_28: Dedicated fixed bed distribution setup RPCs for Office Admin and Admin users.
-- Adds:
--   private.bdft_replace_fixed_bed_owners(text, jsonb)
--   public.office_admin_read_fixed_beds(uuid)
--   public.office_admin_save_fixed_beds(uuid, jsonb)
--   public.ward_admin_save_fixed_beds(uuid, jsonb)
--
-- Office Admin RPCs deliberately exclude patient identity and bed occupancy fields.
-- Rollback: migrations/r2_0_28_fixed_bed_distribution_setup.rollback.sql

CREATE OR REPLACE FUNCTION private.bdft_replace_fixed_bed_owners(
  p_actor text,
  p_owners jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $function$
DECLARE
  v_item jsonb;
  v_bed text;
  v_res text;
  v_bed_label text;
  v_res_role text;
  v_res_active boolean;
  v_res_name text;
  v_seen_beds text[] := ARRAY[]::text[];
BEGIN
  IF p_owners IS NULL OR pg_catalog.jsonb_typeof(p_owners) <> 'array' THEN
    RAISE EXCEPTION 'Fixed bed assignments payload must be a JSON array';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('ward-bdft-bed-owners')
  );

  FOR v_item IN
    SELECT value FROM pg_catalog.jsonb_array_elements(p_owners)
  LOOP
    IF pg_catalog.jsonb_typeof(v_item) <> 'object' THEN
      RAISE EXCEPTION 'Each fixed bed assignment must be an object';
    END IF;

    v_bed := NULLIF(pg_catalog.btrim(COALESCE(v_item->>'bedId', v_item->>'bed_id', '')), '');
    v_res := NULLIF(pg_catalog.btrim(COALESCE(v_item->>'residentId', v_item->>'resident_id', '')), '');

    IF v_bed IS NULL OR v_res IS NULL THEN
      RAISE EXCEPTION 'Each fixed bed assignment requires both a bed and a resident';
    END IF;

    SELECT b.bed_number
      INTO v_bed_label
    FROM public.beds b
    WHERE b.id = v_bed
      AND b.active IS NOT FALSE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Unknown or inactive bed %', v_bed;
    END IF;

    IF v_bed = ANY(v_seen_beds) THEN
      RAISE EXCEPTION 'Bed % cannot be assigned to more than one resident', v_bed_label;
    END IF;
    v_seen_beds := pg_catalog.array_append(v_seen_beds, v_bed);

    SELECT r.role,
           COALESCE(r.active, true),
           COALESCE(NULLIF(pg_catalog.btrim(r.display_name), ''), r.username, r.id)
      INTO v_res_role, v_res_active, v_res_name
    FROM public.residents r
    WHERE r.id = v_res;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Resident % was not found', v_res;
    END IF;

    IF pg_catalog.lower(COALESCE(v_res_role, '')) IN ('intern', 'consultant', 'viewer', 'office_admin', 'nurse') THEN
      RAISE EXCEPTION '% cannot hold fixed ward beds', v_res_name;
    END IF;

    IF NOT v_res_active
       AND NOT EXISTS (
         SELECT 1
         FROM public.bdft_bed_owners o
         WHERE o.bed_id = v_bed
           AND o.resident_id = v_res
       ) THEN
      RAISE EXCEPTION 'Cannot assign fixed bed % to inactive resident %', v_bed_label, v_res_name;
    END IF;
  END LOOP;

  -- Explicit WHERE clause required by Supabase pg_safeupdate.
  DELETE FROM public.bdft_bed_owners WHERE bed_id IS NOT NULL;

  FOR v_item IN
    SELECT value FROM pg_catalog.jsonb_array_elements(p_owners)
  LOOP
    v_bed := pg_catalog.btrim(COALESCE(v_item->>'bedId', v_item->>'bed_id', ''));
    v_res := pg_catalog.btrim(COALESCE(v_item->>'residentId', v_item->>'resident_id', ''));

    INSERT INTO public.bdft_bed_owners(bed_id, resident_id, updated_by, updated_at)
    VALUES (v_bed, v_res, p_actor, pg_catalog.now());
  END LOOP;
END;
$function$;

REVOKE ALL ON FUNCTION private.bdft_replace_fixed_bed_owners(text, jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.office_admin_read_fixed_beds(p_token uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor text;
  v_residents jsonb;
  v_beds jsonb;
  v_owners jsonb;
BEGIN
  v_actor := private.require_office_admin(p_token);

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', r.id,
        'username', r.username,
        'display_name', r.display_name,
        'full_name', r.full_name,
        'role', r.role,
        'active', COALESCE(r.active, true),
        'bdft_batch', r.bdft_batch,
        'bdft_short', r.bdft_short,
        'bdft_order', r.bdft_order
      )
      ORDER BY COALESCE(r.active, true) DESC,
               COALESCE(r.bdft_order, 1000000),
               COALESCE(r.display_name, r.username, r.id),
               r.id
    ),
    '[]'::jsonb
  )
  INTO v_residents
  FROM public.residents r
  WHERE pg_catalog.lower(COALESCE(r.role, '')) NOT IN ('intern', 'consultant', 'viewer', 'office_admin', 'nurse');

  -- Deliberately excludes current_patient_id and any patient/occupancy fields.
  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', b.id,
        'bed_number', b.bed_number,
        'section_id', b.section_id,
        'section_name', COALESCE(ws.name, ''),
        'section_sort_order', COALESCE(ws.sort_order, 999),
        'active', b.active IS NOT FALSE
      )
      ORDER BY COALESCE(ws.sort_order, 999), b.bed_number, b.id
    ),
    '[]'::jsonb
  )
  INTO v_beds
  FROM public.beds b
  LEFT JOIN public.ward_sections ws ON ws.id = b.section_id
  WHERE b.active IS NOT FALSE;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'bed_id', o.bed_id,
        'resident_id', o.resident_id,
        'updated_at', o.updated_at
      )
      ORDER BY o.bed_id
    ),
    '[]'::jsonb
  )
  INTO v_owners
  FROM public.bdft_bed_owners o;

  RETURN pg_catalog.jsonb_build_object(
    'ok', true,
    'residents', v_residents,
    'beds', v_beds,
    'owners', v_owners
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.office_admin_read_fixed_beds(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.office_admin_read_fixed_beds(uuid) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.office_admin_save_fixed_beds(
  p_token uuid,
  p_owners jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor text;
BEGIN
  v_actor := private.require_office_admin(p_token);
  PERFORM private.bdft_replace_fixed_bed_owners(v_actor, p_owners);
  RETURN public.office_admin_read_fixed_beds(p_token);
END;
$function$;

REVOKE ALL ON FUNCTION public.office_admin_save_fixed_beds(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.office_admin_save_fixed_beds(uuid, jsonb) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.ward_admin_save_fixed_beds(
  p_token uuid,
  p_owners jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  a record;
BEGIN
  SELECT * INTO a FROM public.bdft_actor(p_token);
  IF a.actor_role <> 'admin' THEN
    RAISE EXCEPTION 'Only an admin can save fixed bed distribution setup'
      USING ERRCODE = '42501';
  END IF;

  PERFORM private.bdft_replace_fixed_bed_owners(a.actor_id, p_owners);
  RETURN public.ward_bdft_state(p_token);
END;
$function$;

REVOKE ALL ON FUNCTION public.ward_admin_save_fixed_beds(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ward_admin_save_fixed_beds(uuid, jsonb) TO anon, authenticated, service_role;
