-- Ward Sync — Ward Chat (WhatsApp-like miscellaneous ward messaging) migration
-- Upgrades public.ward_broadcasts & RPCs with:
--   1. reply_to_id for quote-replies (nullable, self-referential FK with ON DELETE SET NULL)
--   2. public.ward_broadcast_reactions table + toggle RPC (ward_broadcast_react) + realtime publication
--   3. 1500-character message limit, rich list metadata (reactions, seen_by readers, reply_preview, sender_role)
--   4. Direct './#/broadcast' notification target_url and 'Ward Chat' notification title

alter table public.ward_broadcasts
  add column if not exists reply_to_id text null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.ward_broadcasts'::regclass
      and conname = 'ward_broadcasts_reply_to_id_fkey'
  ) then
    alter table public.ward_broadcasts
      add constraint ward_broadcasts_reply_to_id_fkey
      foreign key (reply_to_id) references public.ward_broadcasts(id) on delete set null;
  end if;
end $$;

create index if not exists ward_broadcasts_created_at_idx
  on public.ward_broadcasts (created_at desc)
  where deleted_at is null;

create table if not exists public.ward_broadcast_reactions (
  broadcast_id text not null references public.ward_broadcasts(id) on delete cascade,
  resident_id text not null references public.residents(id) on delete cascade,
  emoji text not null,
  created_at timestamptz not null default now(),
  primary key (broadcast_id, resident_id, emoji)
);

alter table public.ward_broadcast_reactions enable row level security;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'ward_broadcast_reactions'
     ) then
    alter publication supabase_realtime add table public.ward_broadcast_reactions;
  end if;
end $$;

drop function if exists public.ward_broadcast_send(uuid, text, text, text, text, text);

create or replace function public.ward_broadcast_send(
  p_session_token uuid,
  p_id text,
  p_body text,
  p_audience text,
  p_patient_id text default null::text,
  p_patient_label text default null::text,
  p_reply_to_id text default null::text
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
  v_reply text;
  v_note uuid;
begin
  select ws.resident_id, coalesce(nullif(btrim(r.display_name), ''), r.username, 'Resident')
    into v_resident_id, v_name
  from public.ward_sessions ws
  join public.residents r on r.id = ws.resident_id and r.active = true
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

  v_aud := lower(trim(coalesce(p_audience, 'everyone')));
  if v_aud not in ('residents', 'faculty', 'everyone') then
    raise exception 'Invalid audience';
  end if;

  v_pid := nullif(trim(coalesce(p_patient_id, '')), '');
  v_label := nullif(trim(coalesce(p_patient_label, '')), '');
  if v_pid is not null then
    perform 1 from public.patients p where p.id = v_pid;
    if not found then
      v_pid := null;
    end if;
  end if;

  v_reply := nullif(trim(coalesce(p_reply_to_id, '')), '');
  if v_reply is not null then
    select b.id into v_reply
    from public.ward_broadcasts b
    where b.id = v_reply and b.deleted_at is null
    limit 1;
  end if;

  insert into public.ward_broadcasts (
    id, body, audience, patient_id, patient_label, sender_id, sender_name, reply_to_id
  )
  values (
    p_id, v_body, v_aud, v_pid, v_label, v_resident_id, coalesce(v_name, 'Resident'), v_reply
  )
  on conflict (id) do nothing;

  begin
    insert into public.notification_events (
      event_type, category, priority, patient_id, actor_id, title, body, target_url, recipient_scope, dedupe_key, metadata
    ) values (
      'broadcast',
      'broadcast',
      'normal',
      v_pid,
      v_resident_id,
      'Ward Chat',
      left(
        coalesce(v_name, 'Team') || ': ' ||
        case when v_label is not null then v_label || ' · ' || v_body else v_body end,
        180
      ),
      './#/broadcast',
      'active_team',
      'broadcast:' || p_id,
      jsonb_build_object('audience', v_aud, 'broadcast_id', p_id, 'reply_to_id', v_reply)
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

create or replace function public.ward_broadcast_mark_read(p_session_token uuid, p_ids text[])
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_resident_id text;
begin
  select ws.resident_id into v_resident_id
  from public.ward_sessions ws
  join public.residents r on r.id = ws.resident_id and r.active is not false
  where ws.token = p_session_token and ws.expires_at > now()
  limit 1;

  if v_resident_id is null then
    raise exception 'Invalid or expired ward session';
  end if;

  insert into public.ward_broadcast_reads (broadcast_id, resident_id)
  select b.id, v_resident_id
  from public.ward_broadcasts b
  where b.id = any(p_ids)
    and b.deleted_at is null
    and b.sender_id <> v_resident_id
  on conflict do nothing;

  return jsonb_build_object('ok', true);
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

  return jsonb_build_object('ok', true);
end;
$function$;

create or replace function public.ward_broadcast_react(
  p_session_token uuid,
  p_id text,
  p_emoji text
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_resident_id text;
  v_role text;
  v_emoji text;
  v_existed boolean;
  v_reactions jsonb;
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

  v_emoji := trim(coalesce(p_emoji, ''));
  if v_emoji not in ('👍', '✅', '❤️', '🙏', '👀', '⚠️') then
    raise exception 'Unsupported reaction emoji';
  end if;

  if not exists (
    select 1
    from public.ward_broadcasts b
    where b.id = p_id
      and b.deleted_at is null
      and (
        b.audience = 'everyone'
        or (b.audience = 'residents' and (v_role in ('resident', 'admin') or b.sender_id = v_resident_id))
        or (b.audience = 'faculty' and (v_role in ('consultant', 'admin') or b.sender_id = v_resident_id))
      )
  ) then
    raise exception 'Message not found';
  end if;

  delete from public.ward_broadcast_reactions
  where broadcast_id = p_id and resident_id = v_resident_id and emoji = v_emoji;
  get diagnostics v_existed = row_count;

  if not v_existed then
    insert into public.ward_broadcast_reactions (broadcast_id, resident_id, emoji)
    values (p_id, v_resident_id, v_emoji)
    on conflict do nothing;
  end if;

  select coalesce((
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
      where br.broadcast_id = p_id
      group by br.emoji
    ) rx
  ), '[]'::jsonb) into v_reactions;

  return jsonb_build_object('ok', true, 'id', p_id, 'toggled', not v_existed, 'reactions', v_reactions);
end;
$function$;

grant execute on function public.ward_broadcast_send(uuid, text, text, text, text, text, text) to anon, authenticated, service_role;
grant execute on function public.ward_broadcast_list(uuid) to anon, authenticated, service_role;
grant execute on function public.ward_broadcast_mark_read(uuid, text[]) to anon, authenticated, service_role;
grant execute on function public.ward_broadcast_delete(uuid, text) to anon, authenticated, service_role;
grant execute on function public.ward_broadcast_react(uuid, text, text) to anon, authenticated, service_role;
