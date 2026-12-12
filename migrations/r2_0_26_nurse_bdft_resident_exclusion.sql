-- R2.0.26: Exclude Nursing Staff (`role = 'nurse'`) completely from resident rosters and BDFT calculations/moves.
-- Also clear BDFT fields/bed ownership when an account is switched into a non-resident role.

-- 1. Clean up any accidental BDFT metadata or bed ownership on nurse/non-resident accounts.
delete from public.bdft_bed_owners o
using public.residents r
where o.resident_id = r.id
  and lower(coalesce(r.role, '')) in ('nurse', 'intern', 'office_admin', 'consultant', 'viewer');

update public.residents
set bdft_short = null,
    bdft_batch = null,
    bdft_order = null
where lower(coalesce(role, '')) in ('nurse', 'intern', 'office_admin', 'viewer')
  and (bdft_short is not null or bdft_batch is not null or bdft_order is not null);

-- 2. Exclude `nurse` from `bdft_compute(text[], text[])` people eligibility.
create or replace function public.bdft_compute(p_included text[], p_absent text[])
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_people jsonb := '[]'::jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_pending jsonb := '[]'::jsonb;
  v_bed text;
  v_label text;
  v_owner text;
  v_batch text;
  v_active boolean;
  v_order int;
  v_prefix text;
  v_num int;
  v_item jsonb;
  v_cand jsonb;
  v_pick text;
  v_min int;
  v_count int;
  v_clean boolean;
  v_adj boolean;
  v_held jsonb := '{}'::jsonb;
  v_counts jsonb := '{}'::jsonb;
begin
  select coalesce(jsonb_agg(to_jsonb(x) order by x.ord, x.name, x.id), '[]'::jsonb) into v_people
  from (
    select r.id, coalesce(r.bdft_batch,'') as batch, coalesce(nullif(btrim(r.bdft_short),''), r.display_name, r.username, r.id) as short,
           r.active is not false as active, coalesce(r.bdft_order, 1000000) as ord, coalesce(r.display_name, r.username, r.id) as name
    from public.residents r
    where lower(coalesce(r.role,'')) not in ('intern','consultant','viewer','office_admin','nurse')
  ) x;
  foreach v_bed in array coalesce(p_included, '{}') loop
    select b.bed_number into v_label from public.beds b where b.id = v_bed and b.active is not false;
    if v_label is null then raise exception 'Unknown bed %', v_bed; end if;
    if not exists (select 1 from public.beds b where b.id = v_bed and nullif(b.current_patient_id,'') is not null) then
      raise exception 'Bed % is not occupied', v_bed;
    end if;
    select o.resident_id into v_owner from public.bdft_bed_owners o where o.bed_id = v_bed;
    if v_label ~ '^(.*?)([0-9]+)$' then
      v_prefix := substring(v_label from '^(.*?)[0-9]+$');
      v_num := substring(v_label from '([0-9]+)$')::int;
    else
      v_prefix := v_label; v_num := null;
    end if;
    v_item := jsonb_build_object('bedId', v_bed, 'label', v_label, 'prefix', v_prefix, 'num', v_num, 'ownerId', v_owner);
    if v_owner is null or not exists (select 1 from jsonb_array_elements(v_people) p where p->>'id' = v_owner) then
      v_rows := v_rows || jsonb_build_array(v_item || jsonb_build_object('holderId', null, 'manual', false, 'reason', 'unmapped', 'disabled', false));
    elsif v_owner = any(coalesce(p_absent, '{}')) then
      v_pending := v_pending || jsonb_build_array(v_item);
    else
      select (p->>'active')::boolean into v_active from jsonb_array_elements(v_people) p where p->>'id' = v_owner;
      v_held := jsonb_set(v_held, array[v_owner], coalesce(v_held->v_owner, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('prefix', v_prefix, 'num', v_num)), true);
      v_counts := jsonb_set(v_counts, array[v_owner], to_jsonb(coalesce((v_counts->>v_owner)::int, 0) + 1), true);
      v_rows := v_rows || jsonb_build_array(v_item || jsonb_build_object('holderId', v_owner, 'manual', false, 'reason', 'kept', 'disabled', not coalesce(v_active, false)));
    end if;
  end loop;
  -- stable bed order
  select coalesce(jsonb_agg(x.item order by x.item->>'prefix', coalesce((x.item->>'num')::int, 0), x.item->>'bedId'), '[]'::jsonb)
    into v_pending
  from jsonb_array_elements(v_pending) as x(item);
  for v_item in select value from jsonb_array_elements(v_pending) loop
    select coalesce(p->>'batch',''), (p->>'active')::boolean into v_batch, v_active
      from jsonb_array_elements(v_people) p where p->>'id' = v_item->>'ownerId';
    v_pick := null; v_min := null; v_clean := false;
    for v_cand in
      select value from jsonb_array_elements(v_people)
      where (value->>'active')::boolean
        and not ((value->>'id') = any(coalesce(p_absent, '{}')))
        and coalesce(value->>'batch','') = coalesce(v_batch,'')
      order by coalesce((value->>'ord')::int, 1000000), value->>'name', value->>'id'
    loop
      v_count := coalesce((v_counts->>(v_cand->>'id'))::int, 0);
      v_adj := exists (
        select 1 from jsonb_array_elements(coalesce(v_held->(v_cand->>'id'), '[]'::jsonb)) h
        where coalesce(h->>'prefix','') = coalesce(v_item->>'prefix','')
          and (h->>'num') is not null and (v_item->>'num') is not null
          and abs((h->>'num')::int - (v_item->>'num')::int) = 1
      );
      if v_min is null or v_count < v_min then
        v_min := v_count; v_pick := v_cand->>'id'; v_clean := not v_adj;
      elsif v_count = v_min and not v_adj and not v_clean then
        v_pick := v_cand->>'id'; v_clean := true;
      end if;
    end loop;
    if v_pick is null then
      v_rows := v_rows || jsonb_build_array(v_item || jsonb_build_object('holderId', null, 'manual', false, 'reason', 'orphan', 'disabled', not coalesce(v_active, true)));
    else
      v_held := jsonb_set(v_held, array[v_pick], coalesce(v_held->v_pick, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('prefix', v_item->>'prefix', 'num', v_item->>'num')), true);
      v_counts := jsonb_set(v_counts, array[v_pick], to_jsonb(coalesce((v_counts->>v_pick)::int, 0) + 1), true);
      v_rows := v_rows || jsonb_build_array(v_item || jsonb_build_object('holderId', v_pick, 'manual', false, 'reason', 'redistributed', 'disabled', not coalesce(v_active, true)));
    end if;
  end loop;
  return v_rows;
end;
$function$;

revoke all on function public.bdft_compute(text[], text[]) from public, anon, authenticated;

-- 3. Exclude `nurse` and `office_admin` from BDFT manual bed move targets.
create or replace function public.ward_bdft_move(p_token uuid, p_version integer, p_bed text, p_to text default null::text, p_allow_adjacent boolean default false)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public'
as $function$
declare
  a record;
  v_head public.bdft_distributions;
  v_row public.bdft_rows;
  v_prefix text;
  v_num integer;
begin
  select * into a from public.bdft_actor(p_token);

  if nullif(btrim(p_bed), '') is null then
    raise exception 'Bed id is required';
  end if;

  select * into v_head
  from public.bdft_distributions
  where status = 'current'
  for update;

  if not found then
    raise exception 'There is no current BDFT to edit';
  end if;

  if v_head.created_by <> a.actor_id then
    raise exception 'Only the maker can edit the current BDFT';
  end if;

  if v_head.version <> p_version then
    raise exception 'BDFT changed since it was opened. Reload before saving';
  end if;

  select * into v_row
  from public.bdft_rows
  where distribution_id = v_head.id
    and bed_id = p_bed
  for update;

  if not found then
    raise exception 'Bed is not part of the current BDFT';
  end if;

  if not v_row.occupied then
    raise exception 'Only occupied beds can be moved';
  end if;

  if p_to is not null and not exists (
    select 1
    from public.residents r
    where r.id = p_to
      and r.active is not false
      and lower(coalesce(r.role,'')) not in ('intern','consultant','viewer','office_admin','nurse')
  ) then
    raise exception 'Target must be an active resident';
  end if;

  if p_to is not null
     and not coalesce(p_allow_adjacent,false)
     and v_row.bed_label ~ '^(.*?)[0-9]+$' then

    v_prefix := substring(v_row.bed_label from '^(.*?)[0-9]+$');
    v_num := substring(v_row.bed_label from '([0-9]+)$')::integer;

    if exists (
      select 1
      from public.bdft_rows r
      where r.distribution_id = v_head.id
        and r.bed_id <> v_row.bed_id
        and r.occupied
        and r.holder_id = p_to
        and r.bed_label ~ '^(.*?)[0-9]+$'
        and substring(r.bed_label from '^(.*?)[0-9]+$') = v_prefix
        and abs(
          substring(r.bed_label from '([0-9]+)$')::integer - v_num
        ) = 1
    ) then
      return jsonb_build_object(
        'ok',false,
        'code','adjacent',
        'message','This move creates adjacent-numbered beds'
      );
    end if;
  end if;

  update public.bdft_rows
  set holder_id = p_to,
      manual = true,
      reason = case
        when p_to is null then 'orphan'
        else 'manual'
      end
  where distribution_id = v_head.id
    and bed_id = v_row.bed_id;

  update public.bdft_distributions
  set version = version + 1,
      updated_by = a.actor_id,
      updated_at = now()
  where id = v_head.id;

  return jsonb_build_object(
    'ok',true,
    'state',public.ward_bdft_state(p_token)
  );
end;
$function$;

-- 4. Keep BDFT bed ownership and open resident shifts clean when changing role to a non-resident role.
create or replace function public.ward_residents_role_guard()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_new_role text := lower(coalesce(new.role,''));
  v_old_role text := lower(coalesce(old.role,''));
begin
  if (
    v_new_role is distinct from v_old_role
    and (
      v_new_role in ('intern','office_admin','nurse','consultant','viewer')
      or v_old_role in ('intern','office_admin','nurse')
    )
  ) or (old.active and not new.active) then
    delete from public.ward_sessions where resident_id = new.id;
    delete from public.ward_intern_sessions where resident_id = new.id;
    delete from public.ward_nurse_sessions where resident_id = new.id;
    delete from private.office_admin_sessions where resident_id = new.id;
  end if;

  if v_new_role in ('intern','office_admin','nurse','consultant','viewer') then
    delete from public.bdft_bed_owners where resident_id = new.id;
    update public.ward_duty
       set ended_at = now()
     where resident_id = new.id
       and ended_at is null;
  end if;
  return new;
end;
$function$;

revoke all on function public.ward_residents_role_guard() from public, anon, authenticated;

-- 5. Clear BDFT profile fields when role changes away from resident/admin via admin or office admin RPCs.
create or replace function public.ward_set_role(p_token uuid, p_username text, p_role text)
 returns integer
 language sql
 security definer
 set search_path to 'pg_catalog', 'public'
as $function$
  with u as (
    update public.residents
    set role = lower(trim(p_role)),
        bdft_short = case
          when lower(trim(p_role)) in ('resident','admin','sr') then bdft_short
          else null
        end,
        bdft_batch = case
          when lower(trim(p_role)) = 'resident' then bdft_batch
          when lower(trim(p_role)) = 'admin' then bdft_batch
          else null
        end,
        bdft_order = case
          when lower(trim(p_role)) in ('resident','admin','sr') then bdft_order
          else null
        end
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

create or replace function public.ward_update_user(p_token uuid, p_username text, p_new_username text, p_display text, p_password text, p_role text)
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
    bdft_short = case when v_role in ('admin','resident','sr') then bdft_short else null end,
    bdft_batch = case when v_role in ('admin','resident','sr') then bdft_batch else null end,
    bdft_order = case when v_role in ('admin','resident','sr') then bdft_order else null end,
    password_hash = case
      when length(coalesce(p_password,'')) >= 6 then crypt(p_password, gen_salt('bf'))
      else password_hash
    end
  where id = v_id;

  return 1;
end;
$function$;

create or replace function public.office_admin_update_user(p_token uuid, p_username text, p_new_username text, p_display text, p_password text, p_role text, p_active boolean, p_email text default null::text, p_designation text default null::text, p_short text default null::text, p_year text default null::text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'extensions'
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
      when v_new_role in ('resident','admin') then bdft_short
      else null
    end,
    bdft_batch=case
      when v_new_role='resident' and p_year is not null then v_year
      when v_new_role in ('resident','admin') then bdft_batch
      else null
    end,
    bdft_order=case
      when v_new_role in ('resident','admin') then bdft_order
      else null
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

-- 6. Prevent nurses / interns / office admins from signing into resident duty shifts.
create or replace function public.ward_sign_duty(p_session_token uuid, p_shift text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_id text;
  v_role text;
  v_shift text;
  v_row public.ward_duty%rowtype;
begin
  select ws.resident_id, lower(r.role) into v_id, v_role
  from public.ward_sessions ws
  join public.residents r on r.id = ws.resident_id
  where ws.token = p_session_token and ws.expires_at > now() and coalesce(r.active, true)
  limit 1;
  if v_id is null then raise exception 'Invalid or expired ward session'; end if;
  if v_role = 'consultant' then raise exception 'This login is view only'; end if;
  if v_role in ('intern','office_admin','nurse','viewer') then raise exception 'Duty sign-in is for residents only'; end if;
  v_shift := lower(trim(coalesce(p_shift, '')));
  if v_shift not in ('morning', 'evening', 'night') then raise exception 'Unknown shift'; end if;
  update public.ward_duty set ended_at = now() where resident_id = v_id and ended_at is null;
  insert into public.ward_duty(resident_id, shift, started_at)
  values (v_id, v_shift, now())
  returning * into v_row;
  return jsonb_build_object('ok', true, 'id', v_row.id, 'shift', v_row.shift, 'started_at', v_row.started_at);
end;
$function$;

create or replace function public.ward_sign_duty(p_session_token uuid, p_shift text, p_area text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_id text;
  v_role text;
  v_shift text;
  v_area text;
  v_row public.ward_duty%rowtype;
begin
  select ws.resident_id, lower(r.role) into v_id, v_role
  from public.ward_sessions ws
  join public.residents r on r.id = ws.resident_id
  where ws.token = p_session_token and ws.expires_at > now() and coalesce(r.active, true)
  limit 1;
  if v_id is null then raise exception 'Invalid or expired ward session'; end if;
  if v_role = 'consultant' then raise exception 'This login is view only'; end if;
  if v_role in ('intern','office_admin','nurse','viewer') then raise exception 'Duty sign-in is for residents only'; end if;
  v_shift := lower(trim(coalesce(p_shift, '')));
  if v_shift not in ('morning', 'evening', 'night') then raise exception 'Unknown shift'; end if;
  v_area := nullif(lower(trim(coalesce(p_area, ''))), '');
  if v_shift = 'morning' then
    if v_area is null then raise exception 'Choose IPD or OPD for the morning shift'; end if;
    if v_area not in ('ipd', 'opd') then raise exception 'Unknown duty area'; end if;
  else
    v_area := null; -- area applies to morning only
  end if;
  update public.ward_duty set ended_at = now() where resident_id = v_id and ended_at is null;
  insert into public.ward_duty(resident_id, shift, started_at, duty_area)
  values (v_id, v_shift, now(), v_area)
  returning * into v_row;
  return jsonb_build_object('ok', true, 'id', v_row.id, 'shift', v_row.shift, 'started_at', v_row.started_at, 'duty_area', v_row.duty_area);
end;
$function$;

-- 7. Include nurse in legacy ward_set_user role list so setting nurse clears BDFT too.
create or replace function public.ward_set_user(p_admin_user text, p_admin_pass text, p_username text, p_role text, p_active boolean)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public'
as $function$
declare
  admin public.residents%rowtype;
  role_n text;
begin
  admin := public.ward_actor_ok(p_admin_user, p_admin_pass, true);
  role_n := lower(trim(coalesce(p_role,'')));
  if role_n not in ('admin','resident','consultant','intern','office_admin','nurse') then
    role_n := null;
  end if;
  update public.residents
  set role = coalesce(role_n, role),
      active = coalesce(p_active, active),
      bdft_short = case when coalesce(role_n, role) in ('admin','resident','sr') then bdft_short else null end,
      bdft_batch = case when coalesce(role_n, role) in ('admin','resident','sr') then bdft_batch else null end,
      bdft_order = case when coalesce(role_n, role) in ('admin','resident','sr') then bdft_order else null end
  where lower(username) = lower(trim(p_username));
  if not found then
    raise exception 'Unknown user' using errcode = '23503';
  end if;
  return jsonb_build_object('ok', true);
end;
$function$;
