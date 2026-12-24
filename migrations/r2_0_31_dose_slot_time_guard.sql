-- Ward Sync R2.0.37 — Server-side IST time guard for scheduled medication doses (Nurse role only)
-- Blocks premature recording of future dates or upcoming same-day slots (AM/Noon/Eve/HS) for nurses
-- while allowing late catch-up, resetting back to 'pending', unscheduled SOS/custom doses, and non-nurse clinicians.

create or replace function public.ward_record_medication_dose(p_token uuid, p_row jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_actor text;
  v_actor_role text;
  v_id text;
  v_order_id text;
  v_patient_id text;
  v_status text;
  v_scheduled_at timestamptz;
  v_given_at timestamptz;
  v_recorded_at timestamptz;
  v_remarks text;
  v_slot_match text[];
  v_slot_day date;
  v_slot_key text;
  v_today_ist date;
  v_slot_unlock_at timestamptz;
begin
  v_actor := public.ward_med_actor(p_token);

  select lower(coalesce(role, '')) into v_actor_role
  from public.residents
  where id = v_actor;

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

  -- Prevent premature charting for deterministic daily slot doses (dose_<orderId>_<YYYY-MM-DD>_<slot>) — Nurse role only
  if coalesce(v_actor_role, '') = 'nurse' and v_status <> 'pending' then
    v_slot_match := regexp_match(v_id, '^dose_.+_([0-9]{4}-[0-9]{2}-[0-9]{2})_(am|pm|eve|hs)$');
    if v_slot_match is not null then
      begin
        v_slot_day := v_slot_match[1]::date;
      exception when others then
        v_slot_day := null;
      end;
      v_slot_key := v_slot_match[2];

      if v_slot_day is not null then
        v_today_ist := (now() at time zone 'Asia/Kolkata')::date;
        if v_slot_day > v_today_ist then
          raise exception 'Dose on % cannot be recorded early', to_char(v_slot_day, 'YYYY-MM-DD');
        end if;

        -- 5-minute clock-skew allowance before UI IST unlock times (AM 00:00, Noon 12:00, Eve 17:00, HS 21:00)
        v_slot_unlock_at := (
          v_slot_day::timestamp + case v_slot_key
            when 'am'  then time '00:00'
            when 'pm'  then time '11:55'
            when 'eve' then time '16:55'
            when 'hs'  then time '20:55'
          end
        ) at time zone 'Asia/Kolkata';

        if now() < v_slot_unlock_at then
          raise exception '%',
            case v_slot_key
              when 'am'  then 'Morning dose opens at 12:00 AM IST'
              when 'pm'  then 'Noon dose opens at 12:00 PM IST'
              when 'eve' then 'Evening dose opens at 5:00 PM IST'
              when 'hs'  then 'Night dose opens at 9:00 PM IST'
            end;
        end if;
      end if;
    end if;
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

notify pgrst, 'reload schema';
