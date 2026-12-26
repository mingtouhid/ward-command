-- Ward Sync — Ward Chat Reaction Names migration (r2_0_36)
-- Updates ward_broadcast_list and ward_broadcast_react so each reaction object includes:
--   users: [{ id, name, reacted_at }, ...]
-- alongside emoji, count, and me.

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
          'me', rx.me,
          'users', rx.users
        ) order by rx.cnt desc, rx.emoji)
        from (
          select
            br.emoji,
            count(*)::int as cnt,
            bool_or(br.resident_id = v_resident_id) as me,
            coalesce(jsonb_agg(jsonb_build_object(
              'id', br.resident_id,
              'name', coalesce(nullif(btrim(r_rx.display_name), ''), r_rx.username, 'Member'),
              'reacted_at', br.created_at
            ) order by br.created_at asc, br.resident_id), '[]'::jsonb) as users
          from public.ward_broadcast_reactions br
          left join public.residents r_rx on r_rx.id = br.resident_id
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

create or replace function public.ward_broadcast_react(p_session_token uuid, p_id text, p_emoji text)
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
      'me', rx.me,
      'users', rx.users
    ) order by rx.cnt desc, rx.emoji)
    from (
      select
        br.emoji,
        count(*)::int as cnt,
        bool_or(br.resident_id = v_resident_id) as me,
        coalesce(jsonb_agg(jsonb_build_object(
          'id', br.resident_id,
          'name', coalesce(nullif(btrim(r_rx.display_name), ''), r_rx.username, 'Member'),
          'reacted_at', br.created_at
        ) order by br.created_at asc, br.resident_id), '[]'::jsonb) as users
      from public.ward_broadcast_reactions br
      left join public.residents r_rx on r_rx.id = br.resident_id
      where br.broadcast_id = p_id
      group by br.emoji
    ) rx
  ), '[]'::jsonb) into v_reactions;

  return jsonb_build_object('ok', true, 'id', p_id, 'toggled', not v_existed, 'reactions', v_reactions);
end;
$function$;

grant execute on function public.ward_broadcast_list(uuid) to anon, authenticated, service_role;
grant execute on function public.ward_broadcast_react(uuid, text, text) to anon, authenticated, service_role;
