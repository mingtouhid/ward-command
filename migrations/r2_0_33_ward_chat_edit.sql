-- Ward Sync — Ward Chat Edit & Delete-for-Everyone migration (r2_0_33)
-- 1. Adds edited_at column on public.ward_broadcasts
-- 2. Adds ward_broadcast_edit RPC (up to 30 minutes by original sender)
-- 3. Updates ward_broadcast_list to expose edited_at
-- 4. Updates ward_broadcast_delete to also clean up the broadcast's notification_events row

alter table public.ward_broadcasts
  add column if not exists edited_at timestamptz null;

create or replace function public.ward_broadcast_edit(
  p_session_token uuid,
  p_id text,
  p_body text,
  p_patient_id text default null::text,
  p_patient_label text default null::text
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_resident_id text;
  v_sender text;
  v_created timestamptz;
  v_body text;
  v_pid text;
  v_label text;
  v_edited_at timestamptz;
begin
  select ws.resident_id into v_resident_id
  from public.ward_sessions ws
  join public.residents r on r.id = ws.resident_id and r.active is not false
  where ws.token = p_session_token and ws.expires_at > now()
  limit 1;

  if v_resident_id is null then
    raise exception 'Invalid or expired ward session';
  end if;

  v_body := trim(coalesce(p_body, ''));
  if length(v_body) = 0 then
    raise exception 'Message is empty';
  end if;
  if length(v_body) > 1500 then
    raise exception 'Message must be 1500 characters or fewer';
  end if;

  select created_at, sender_id into v_created, v_sender
  from public.ward_broadcasts
  where id = p_id and deleted_at is null;

  if v_sender is null then
    raise exception 'Message not found';
  end if;
  if v_sender <> v_resident_id then
    raise exception 'Only the sender can edit this';
  end if;
  if now() > v_created + interval '30 minutes' then
    raise exception 'Edit window has closed';
  end if;

  v_pid := nullif(trim(coalesce(p_patient_id, '')), '');
  v_label := nullif(trim(coalesce(p_patient_label, '')), '');
  if v_pid is not null then
    perform 1 from public.patients p where p.id = v_pid;
    if not found then
      v_pid := null;
    end if;
  end if;

  update public.ward_broadcasts
  set body = v_body,
      patient_id = v_pid,
      patient_label = v_label,
      edited_at = now()
  where id = p_id and deleted_at is null
  returning edited_at into v_edited_at;

  begin
    update public.notification_events
    set patient_id = v_pid,
        body = left(
          coalesce((select sender_name from public.ward_broadcasts where id = p_id), 'Team') || ': ' ||
          case when v_label is not null then v_label || ' · ' || v_body else v_body end,
          180
        )
    where dedupe_key = 'broadcast:' || p_id
      and actor_id = v_resident_id;
  exception when others then
    null;
  end;

  return jsonb_build_object('ok', true, 'id', p_id, 'edited_at', v_edited_at);
end;
$function$;

create or replace function public.ward_broadcast_delete(p_session_token uuid, p_id text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_resident_id text;
  v_created timestamptz;
  v_sender text;
begin
  select ws.resident_id into v_resident_id
  from public.ward_sessions ws
  join public.residents r on r.id = ws.resident_id and r.active is not false
  where ws.token = p_session_token and ws.expires_at > now()
  limit 1;

  if v_resident_id is null then
    raise exception 'Invalid or expired ward session';
  end if;

  select created_at, sender_id into v_created, v_sender
  from public.ward_broadcasts
  where id = p_id and deleted_at is null;

  if v_sender is null then
    raise exception 'Message not found';
  end if;
  if v_sender <> v_resident_id then
    raise exception 'Only the sender can delete this';
  end if;
  if now() > v_created + interval '30 minutes' then
    raise exception 'Delete window has closed';
  end if;

  update public.ward_broadcasts
  set deleted_at = now(), deleted_by = v_resident_id
  where id = p_id;

  begin
    delete from public.notification_events
    where dedupe_key = 'broadcast:' || p_id
      and actor_id = v_resident_id;
  exception when others then
    null;
  end;

  return jsonb_build_object('ok', true);
end;
$function$;

create or replace function public.ward_broadcast_list(p_session_token uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_resident_id text;
  v_role text;
  v_rows jsonb;
begin
  select ws.resident_id, lower(coalesce(r.role, ''))
    into v_resident_id, v_role
  from public.ward_sessions ws
  join public.residents r on r.id = ws.resident_id and r.active is not false
  where ws.token = p_session_token and ws.expires_at > now()
  limit 1;

  if v_resident_id is null then
    raise exception 'Invalid or expired ward session';
  end if;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb)
    into v_rows
  from (
    select
      b.id,
      b.body,
      b.audience,
      b.patient_id,
      b.patient_label,
      b.sender_id,
      b.sender_name,
      lower(coalesce(rs.role, 'resident')) as sender_role,
      b.created_at,
      b.edited_at,
      b.reply_to_id,
      case
        when b.reply_to_id is not null then (
          select jsonb_build_object(
            'id', rp.id,
            'sender_id', rp.sender_id,
            'sender_name', rp.sender_name,
            'body', case when rp.deleted_at is not null then '' else left(rp.body, 140) end,
            'deleted', rp.deleted_at is not null
          )
          from public.ward_broadcasts rp
          where rp.id = b.reply_to_id
          limit 1
        )
        else null
      end as reply_preview,
      (
        select count(*)::int
        from public.ward_broadcast_reads r2
        where r2.broadcast_id = b.id and r2.resident_id <> b.sender_id
      ) as seen_count,
      exists (
        select 1
        from public.ward_broadcast_reads r3
        where r3.broadcast_id = b.id and r3.resident_id = v_resident_id
      ) as seen_by_me,
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', rr.resident_id,
          'name', coalesce(nullif(btrim(r_seen.display_name), ''), r_seen.username, 'Member'),
          'read_at', rr.read_at
        ) order by rr.read_at desc)
        from (
          select r4.resident_id, r4.read_at
          from public.ward_broadcast_reads r4
          where r4.broadcast_id = b.id and r4.resident_id <> b.sender_id
          order by r4.read_at desc
          limit 30
        ) rr
        left join public.residents r_seen on r_seen.id = rr.resident_id
      ), '[]'::jsonb) as seen_by,
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'emoji', rx.emoji,
          'count', rx.cnt,
          'me', rx.me
        ) order by rx.cnt desc, rx.emoji)
        from (
          select
            br.emoji,
            count(*)::int as cnt,
            bool_or(br.resident_id = v_resident_id) as me
          from public.ward_broadcast_reactions br
          where br.broadcast_id = b.id
          group by br.emoji
        ) rx
      ), '[]'::jsonb) as reactions
    from public.ward_broadcasts b
    left join public.residents rs on rs.id = b.sender_id
    where b.deleted_at is null
      and (
        b.audience = 'everyone'
        or (b.audience = 'residents' and (v_role in ('resident', 'admin') or b.sender_id = v_resident_id))
        or (b.audience = 'faculty' and (v_role in ('consultant', 'admin') or b.sender_id = v_resident_id))
      )
    order by b.created_at desc
    limit 120
  ) x;

  return jsonb_build_object('ok', true, 'rows', v_rows);
end;
$function$;

grant execute on function public.ward_broadcast_edit(uuid, text, text, text, text) to anon, authenticated, service_role;
grant execute on function public.ward_broadcast_delete(uuid, text) to anon, authenticated, service_role;
grant execute on function public.ward_broadcast_list(uuid) to anon, authenticated, service_role;
