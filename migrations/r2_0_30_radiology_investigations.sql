-- Ward Sync R2.0.36 — Radiological investigations support (USG, X-Ray, CT, MRI, etc.)
-- Idempotent. Allows department='radiology' on lab_reports and up to 2000-character free-text
-- findings in lab_results.value_text with no unit or reference constraints.

alter table public.lab_reports drop constraint if exists lab_reports_department_check;
alter table public.lab_reports
  add constraint lab_reports_department_check
  check (department in ('pathology','biochemistry','radiology','other'));

alter table public.lab_results drop constraint if exists lab_results_value_text_check;
alter table public.lab_results
  add constraint lab_results_value_text_check
  check (value_text is null or length(value_text) <= 2000);

do $$
declare
  v_def text;
  v_old_dept text := $s$IF v_dept NOT IN ('pathology','biochemistry','other') THEN RAISE EXCEPTION 'Unknown lab department'; END IF;$s$;
  v_new_dept text := $s$IF v_dept NOT IN ('pathology','biochemistry','radiology','other') THEN RAISE EXCEPTION 'Unknown lab department'; END IF;$s$;
  v_old_det text := $s$    SELECT string_agg(test_name_printed||' '||coalesce(value_text, trim_scale(value_num)::text)||coalesce(' '||unit,'')||
             CASE WHEN flag IN ('CRIT_H','CRIT_L','URGENT') THEN ' (critical)' ELSE ' ('||flag||')' END, '; ' ORDER BY sort_order)
      INTO v_detail FROM _lab_new WHERE flag IS NOT NULL;
    v_title := 'Investigations added'||CASE WHEN v_entry='ocr' THEN ' (scanned)' ELSE '' END||' · '||v_plabel||CASE WHEN v_ncrit>0 THEN ' · '||v_ncrit||' critical' ELSE '' END;
    INSERT INTO public.activity_log(id, patient_id, kind, title, detail, actor_id, created_at)
    VALUES ('lab-'||coalesce(v_op, v_id), v_pid, 'lab', left(v_title,200),
            left(coalesce(v_detail,'All values within range')||CASE WHEN v_match='override' THEN E'\nName override: '||v_reason ELSE '' END,1000), v_resident_id, now())$s$;
  v_new_det text := $s$    SELECT string_agg(test_name_printed||' '||coalesce(value_text, trim_scale(value_num)::text)||coalesce(' '||unit,'')||
             CASE WHEN flag IN ('CRIT_H','CRIT_L','URGENT') THEN ' (critical)' ELSE ' ('||flag||')' END, '; ' ORDER BY sort_order)
      INTO v_detail FROM _lab_new WHERE flag IS NOT NULL;
    IF v_detail IS NULL AND (v_dept = 'radiology' OR 'Radiology' = ANY(v_panels) OR EXISTS (SELECT 1 FROM _lab_new WHERE left(test_code,4) = 'rad_')) THEN
      SELECT string_agg(test_name_printed||': '||left(coalesce(value_text,''),240), '; ' ORDER BY sort_order)
        INTO v_detail FROM _lab_new WHERE left(test_code,4) = 'rad_' AND coalesce(value_text,'') <> '';
    END IF;
    v_title := 'Investigations added'||CASE WHEN v_entry='ocr' THEN ' (scanned)' ELSE '' END||' · '||v_plabel||CASE WHEN v_ncrit>0 THEN ' · '||v_ncrit||' critical' ELSE '' END;
    INSERT INTO public.activity_log(id, patient_id, kind, title, detail, actor_id, created_at)
    VALUES ('lab-'||coalesce(v_op, v_id), v_pid, 'lab', left(v_title,200),
            left(coalesce(v_detail, CASE WHEN v_dept='radiology' THEN 'Radiology findings recorded' ELSE 'All values within range' END)||CASE WHEN v_match='override' THEN E'\nName override: '||v_reason ELSE '' END,1000), v_resident_id, now())$s$;
  v_old_diff text := $s$    ELSIF v_o.value_num IS DISTINCT FROM v_o.n_num OR v_o.value_text IS DISTINCT FROM v_o.n_text OR v_o.unit IS DISTINCT FROM v_o.n_unit THEN
      v_diff := v_diff || (v_o.n_name||' '||coalesce(v_o.value_text, trim_scale(v_o.value_num)::text)||' → '||coalesce(v_o.n_text, trim_scale(v_o.n_num)::text)||coalesce(' '||v_o.n_unit,''));
      v_changes := v_changes || jsonb_build_object('test',v_o.test_code,'old',coalesce(v_o.value_text, trim_scale(v_o.value_num)::text),'new',coalesce(v_o.n_text, trim_scale(v_o.n_num)::text),'unit',v_o.n_unit);
    END IF;$s$;
  v_new_diff text := $s$    ELSIF v_o.test_name_printed IS DISTINCT FROM v_o.n_name AND v_o.value_num IS NOT DISTINCT FROM v_o.n_num AND v_o.value_text IS NOT DISTINCT FROM v_o.n_text AND v_o.unit IS NOT DISTINCT FROM v_o.n_unit THEN
      v_diff := v_diff || (v_o.test_name_printed||' → '||v_o.n_name);
      v_changes := v_changes || jsonb_build_object('test',v_o.n_code,'field','test_name_printed','old',v_o.test_name_printed,'new',v_o.n_name);
    ELSIF v_o.test_name_printed IS DISTINCT FROM v_o.n_name OR v_o.value_num IS DISTINCT FROM v_o.n_num OR v_o.value_text IS DISTINCT FROM v_o.n_text OR v_o.unit IS DISTINCT FROM v_o.n_unit THEN
      v_diff := v_diff || (v_o.n_name||' '||coalesce(v_o.value_text, trim_scale(v_o.value_num)::text)||' → '||coalesce(v_o.n_text, trim_scale(v_o.n_num)::text)||coalesce(' '||v_o.n_unit,''));
      v_changes := v_changes || jsonb_build_object('test',v_o.test_code,'name',v_o.n_name,'old',coalesce(v_o.value_text, trim_scale(v_o.value_num)::text),'new',coalesce(v_o.n_text, trim_scale(v_o.n_num)::text),'unit',v_o.n_unit);
    END IF;$s$;
begin
  select pg_get_functiondef('public.ward_save_lab_report(uuid,jsonb)'::regprocedure) into v_def;
  if position(v_old_dept in v_def) = 0 and position(v_new_dept in v_def) = 0 then
    raise exception 'ward_save_lab_report dept anchor missing';
  end if;
  if position(v_old_dept in v_def) > 0 then
    v_def := replace(v_def, v_old_dept, v_new_dept);
  end if;
  if position('left(v_txt,2000)' in v_def) = 0 then
    if position('left(v_txt,200)' in v_def) = 0 then
      raise exception 'ward_save_lab_report value_text length anchor missing';
    end if;
    v_def := replace(v_def, 'left(v_txt,200)', 'left(v_txt,2000)');
  end if;
  if position('Radiology findings recorded' in v_def) = 0 then
    if position(v_old_det in v_def) = 0 then
      raise exception 'ward_save_lab_report activity detail anchor missing';
    end if;
    v_def := replace(v_def, v_old_det, v_new_det);
  end if;
  if position('test_name_printed IS DISTINCT FROM v_o.n_name' in v_def) = 0 then
    if position(v_old_diff in v_def) = 0 then
      raise exception 'ward_save_lab_report diff anchor missing';
    end if;
    v_def := replace(v_def, v_old_diff, v_new_diff);
  end if;
  execute v_def;
end $$;
