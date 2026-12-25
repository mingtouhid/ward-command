-- Rollback for r2_0_32_ward_chat.sql

drop function if exists public.ward_broadcast_react(uuid, text, text);
drop function if exists public.ward_broadcast_send(uuid, text, text, text, text, text, text);

create or replace function public.ward_broadcast_send(
  p_session_token uuid,
  p_id text,
  p_body text,
  p_audience text,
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
  v_name text;
  v_body text;
  v_aud text;
  v_label text;
  v_pid text;
  v_note uuid;
begin
  select ws.resident_id, r.display_name
    into v_resident_id, v_name
  from public.ward_sessions ws
  join public.residents r on r.id = ws.resident_id and r.active = true
  where ws.token = p_session_token and ws.expires_at > now()
  limit 1;
  if v_resident_id is null then raise exception 'Invalid or expired ward session'; end if;
  v_body := trim(coalesce(p_body, ''));
  if length(v_body) = 0 then raise exception 'Message is empty'; end if;
  if length(v_body) > 400 then raise exception 'Message is too long'; end if;
  v_aud := lower(trim(coalesce(p_audience, 'everyone')));
  if v_aud not in ('residents', 'faculty', 'everyone') then raise exception 'Invalid audience'; end if;
  v_pid := nullif(trim(coalesce(p_patient_id, '')), '');
  v_label := nullif(trim(coalesce(p_patient_label, '')), '');
  if v_pid is not null then
    perform 1 from public.patients p where p.id = v_pid;
    if not found then v_pid := null; end if;
  end if;
  insert into public.ward_broadcasts (id, body, audience, patient_id, patient_label, sender_id, sender_name)
  values (p_id, v_body, v_aud, v_pid, v_label, v_resident_id, coalesce(v_name, 'Resident'))
  on conflict (id) do nothing;
  begin
    insert into public.notification_events (
      event_type, category, priority, patient_id, actor_id, title, body, target_url, recipient_scope, dedupe_key, metadata
    ) values (
      'broadcast', 'broadcast', 'normal', v_pid, v_resident_id, 'Broadcast',
      left(case when v_label is not null then v_label || ' · ' || v_body else v_body end, 180),
      './#/more',
      'active_team',
      'broadcast:' || p_id,
      jsonb_build_object('audience', v_aud, 'broadcast_id', p_id)
    )
    on conflict (dedupe_key) do update set title = excluded.title
    returning id into v_note;
  exception when others then
    v_note := null;
  end;
  return jsonb_build_object('ok', true, 'id', p_id, 'notification_id', v_note);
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
  select ws.resident_id, lower(r.role) into v_resident_id, v_role
  from public.ward_sessions ws join public.residents r on r.id = ws.resident_id
  where ws.token = p_session_token and ws.expires_at > now() limit 1;
  if v_resident_id is null then raise exception 'Invalid or expired ward session'; end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb) into v_rows
  from (
    select b.id, b.body, b.audience, b.patient_id, b.patient_label, b.sender_id, b.sender_name, b.created_at,
           (select count(*) from public.ward_broadcast_reads r2 where r2.broadcast_id = b.id and r2.resident_id <> b.sender_id) as seen_count,
           exists (select 1 from public.ward_broadcast_reads r3 where r3.broadcast_id = b.id and r3.resident_id = v_resident_id) as seen_by_me
    from public.ward_broadcasts b
    where b.deleted_at is null
      and (
        b.audience = 'everyone'
        or (b.audience = 'residents' and (v_role = 'resident' or b.sender_id = v_resident_id))
        or (b.audience = 'faculty' and (v_role in ('consultant', 'admin') or b.sender_id = v_resident_id))
      )
    order by b.created_at desc
    limit 80
  ) x;
  return jsonb_build_object('ok', true, 'rows', v_rows);
end;
$function$;

create or replace function public.ward_broadcast_delete(p_session_token uuid, p_id text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare v_resident_id text; v_created timestamptz; v_sender text;
begin
  select ws.resident_id into v_resident_id from public.ward_sessions ws where ws.token = p_session_token and ws.expires_at > now();
  if v_resident_id is null then raise exception 'Invalid or expired ward session'; end if;
  select created_at, sender_id into v_created, v_sender from public.ward_broadcasts where id = p_id and deleted_at is null;
  if v_sender is null then raise exception 'Message not found'; end if;
  if v_sender <> v_resident_id then raise exception 'Only the sender can delete this'; end if;
  if now() > v_created + interval '5 minutes' then raise exception 'Delete window has closed'; end if;
  update public.ward_broadcasts set deleted_at = now(), deleted_by = v_resident_id where id = p_id;
  return jsonb_build_object('ok', true);
end;
$function$;

drop table if exists public.ward_broadcast_reactions;
alter table public.ward_broadcasts drop constraint if exists ward_broadcasts_reply_to_id_fkey;
alter table public.ward_broadcasts drop column if exists reply_to_id;
