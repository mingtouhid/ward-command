-- Ward Sync — Admin Push Popup Link Field & Copy Support (r2_0_37)
-- Adds:
--   1. public.ward_popup_messages.link_url (nullable http/https URL, up to 1000 chars)
--   2. Exposes link_url in ward_popup_inbox & ward_admin_popup_list
--   3. Accepts and validates p_link_url in ward_admin_popup_upsert

alter table public.ward_popup_messages
  add column if not exists link_url text null;

do $$
begin
  alter table public.ward_popup_messages
    drop constraint if exists ward_popup_messages_link_url_check;
  alter table public.ward_popup_messages
    add constraint ward_popup_messages_link_url_check
    check (
      link_url is null
      or (length(link_url) <= 1000 and link_url ~* '^https?://[^\s]+$')
    );
end $$;

create or replace function public.ward_popup_inbox(p_session_token uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_resident_id text;
  v_role text;
  v_items jsonb;
  v_unread integer;
begin
  select s.resident_id, s.role
    into v_resident_id, v_role
  from private.ward_resolve_any_session(p_session_token) s
  limit 1;

  if v_resident_id is null then
    raise exception 'Invalid or expired ward session' using errcode = '28000';
  end if;

  select coalesce(pg_catalog.jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb),
         count(*) filter (where x.is_live and x.dismissed_at is null)::int
    into v_items, v_unread
  from (
    select
      m.id,
      m.kind,
      m.theme,
      m.title,
      m.subtitle,
      m.body,
      m.link_url,
      m.cta_label,
      m.cta_action,
      m.dismiss_label,
      m.target_roles,
      m.send_push,
      m.active,
      m.starts_at,
      m.expires_at,
      m.created_by,
      m.created_by_name,
      m.created_at,
      m.updated_at,
      (
        m.active = true
        and m.starts_at <= pg_catalog.now()
        and (m.expires_at is null or m.expires_at > pg_catalog.now())
      ) as is_live,
      rd.seen_at,
      rd.dismissed_at
    from public.ward_popup_messages m
    left join public.ward_popup_reads rd
      on rd.popup_id = m.id
     and rd.resident_id = v_resident_id
    where m.deleted_at is null
      and m.active = true
      and m.starts_at <= pg_catalog.now()
      and v_role = any(m.target_roles)
    order by m.created_at desc
    limit 50
  ) x;

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'resident_id', v_resident_id,
    'role', v_role,
    'unread_count', coalesce(v_unread, 0),
    'items', coalesce(v_items, '[]'::jsonb)
  );
end;
$function$;

create or replace function public.ward_admin_popup_list(p_session_token uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_admin_id text;
  v_items jsonb;
begin
  select a.resident_id into v_admin_id
  from private.ward_require_admin_session(p_session_token) a
  limit 1;

  select coalesce(pg_catalog.jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb)
    into v_items
  from (
    select
      m.id,
      m.kind,
      m.theme,
      m.title,
      m.subtitle,
      m.body,
      m.link_url,
      m.cta_label,
      m.cta_action,
      m.dismiss_label,
      m.target_roles,
      m.send_push,
      m.active,
      m.starts_at,
      m.expires_at,
      m.created_by,
      m.created_by_name,
      m.notification_id,
      m.created_at,
      m.updated_at,
      (
        m.active = true
        and m.starts_at <= pg_catalog.now()
        and (m.expires_at is null or m.expires_at > pg_catalog.now())
      ) as is_live,
      (
        select count(*)::int
        from public.ward_popup_reads r
        where r.popup_id = m.id
      ) as seen_count,
      (
        select count(*)::int
        from public.ward_popup_reads r
        where r.popup_id = m.id and r.dismissed_at is not null
      ) as dismissed_count,
      (
        select count(*)::int
        from public.residents res
        where coalesce(res.active, true)
          and lower(coalesce(res.role, '')) = any(m.target_roles)
      ) as audience_count
    from public.ward_popup_messages m
    where m.deleted_at is null
    order by m.created_at desc
    limit 60
  ) x;

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'admin_id', v_admin_id,
    'items', coalesce(v_items, '[]'::jsonb)
  );
end;
$function$;

drop function if exists public.ward_admin_popup_upsert(
  uuid, text, text, text, text, text, text, text, text, text,
  text[], boolean, boolean, timestamptz, timestamptz, boolean
);

create or replace function public.ward_admin_popup_upsert(
  p_session_token uuid,
  p_id text default null::text,
  p_kind text default 'notice'::text,
  p_theme text default 'auto'::text,
  p_title text default ''::text,
  p_subtitle text default null::text,
  p_body text default ''::text,
  p_cta_label text default null::text,
  p_cta_action text default 'none'::text,
  p_dismiss_label text default 'Got it'::text,
  p_target_roles text[] default null::text[],
  p_send_push boolean default false,
  p_active boolean default true,
  p_starts_at timestamptz default null::timestamptz,
  p_expires_at timestamptz default null::timestamptz,
  p_reset_reads boolean default false,
  p_link_url text default null::text
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_admin_id text;
  v_admin_name text;
  v_id text;
  v_kind text;
  v_theme text;
  v_title text;
  v_subtitle text;
  v_body text;
  v_link_url text;
  v_cta_label text;
  v_cta_action text;
  v_dismiss_label text;
  v_roles text[];
  v_starts timestamptz;
  v_expires timestamptz;
  v_prev_notif uuid;
  v_notif_id uuid;
  v_dispatch_required boolean := false;
  v_push_body text;
begin
  select a.resident_id, a.display_name
    into v_admin_id, v_admin_name
  from private.ward_require_admin_session(p_session_token) a
  limit 1;

  v_id := coalesce(nullif(btrim(coalesce(p_id, '')), ''), 'pop_' || replace(pg_catalog.gen_random_uuid()::text, '-', ''));
  if length(v_id) > 80 then
    raise exception 'Popup id too long';
  end if;

  v_kind := lower(btrim(coalesce(p_kind, 'notice')));
  if v_kind not in ('update', 'changelog', 'greeting', 'notice') then
    raise exception 'Invalid message kind';
  end if;

  v_theme := lower(btrim(coalesce(p_theme, 'auto')));
  if v_theme not in ('auto', 'teal', 'indigo', 'amber', 'rose', 'festive') then
    raise exception 'Invalid popup theme';
  end if;

  v_title := btrim(coalesce(p_title, ''));
  if length(v_title) = 0 then
    raise exception 'Title is required';
  end if;
  if length(v_title) > 140 then
    raise exception 'Title must be 140 characters or fewer';
  end if;

  v_subtitle := nullif(btrim(coalesce(p_subtitle, '')), '');
  if v_subtitle is not null and length(v_subtitle) > 180 then
    raise exception 'Subtitle must be 180 characters or fewer';
  end if;

  v_body := btrim(coalesce(p_body, ''));
  if length(v_body) = 0 then
    raise exception 'Message content is required';
  end if;
  if length(v_body) > 3000 then
    raise exception 'Message content must be 3000 characters or fewer';
  end if;

  v_link_url := nullif(btrim(coalesce(p_link_url, '')), '');
  if v_link_url is not null then
    if length(v_link_url) > 1000 then
      raise exception 'Link must be 1000 characters or fewer';
    end if;
    if v_link_url !~* '^https?://[^\s]+$' then
      raise exception 'Link must start with https:// or http://';
    end if;
  end if;

  v_cta_action := lower(coalesce(nullif(btrim(coalesce(p_cta_action, '')), ''), 'none'));
  if v_cta_action not in ('none', 'check_update', 'route_broadcast', 'route_bdft', 'route_pgrosters', 'route_facultyrosters', 'route_about') then
    raise exception 'Invalid button action';
  end if;

  v_cta_label := nullif(btrim(coalesce(p_cta_label, '')), '');
  if v_cta_action = 'none' then
    v_cta_label := null;
  elsif v_cta_label is null then
    v_cta_label := case v_cta_action
      when 'check_update' then 'Check for update'
      when 'route_broadcast' then 'Open Ward Chat'
      when 'route_bdft' then 'Open BDFT'
      when 'route_pgrosters' then 'View PG Rosters'
      when 'route_facultyrosters' then 'View Faculty Rosters'
      when 'route_about' then 'About Ward Sync'
      else null
    end;
  end if;
  if v_cta_label is not null and length(v_cta_label) > 40 then
    raise exception 'Action label must be 40 characters or fewer';
  end if;

  v_dismiss_label := coalesce(nullif(btrim(coalesce(p_dismiss_label, '')), ''), 'Got it');
  if length(v_dismiss_label) > 30 then
    raise exception 'Dismiss label must be 30 characters or fewer';
  end if;

  select coalesce(array_agg(distinct x), array[]::text[])
    into v_roles
  from unnest(coalesce(p_target_roles, array['admin','resident','consultant','intern','nurse','office_admin']::text[])) as t(raw_role)
  cross join lateral (select lower(btrim(coalesce(t.raw_role, ''))) as x) norm
  where norm.x in ('admin', 'resident', 'consultant', 'intern', 'nurse', 'office_admin');

  if coalesce(array_length(v_roles, 1), 0) = 0 then
    raise exception 'Select at least one target role';
  end if;

  v_starts := coalesce(p_starts_at, pg_catalog.now());
  v_expires := p_expires_at;
  if v_expires is not null and v_expires <= v_starts then
    raise exception 'Expiry time must be after the start time';
  end if;

  select m.notification_id
    into v_prev_notif
  from public.ward_popup_messages m
  where m.id = v_id
    and m.deleted_at is null
  limit 1;

  v_notif_id := v_prev_notif;

  insert into public.ward_popup_messages (
    id, kind, theme, title, subtitle, body, link_url, cta_label, cta_action, dismiss_label,
    target_roles, send_push, active, starts_at, expires_at,
    created_by, created_by_name, notification_id, created_at, updated_at, deleted_at
  ) values (
    v_id, v_kind, v_theme, v_title, v_subtitle, v_body, v_link_url, v_cta_label, v_cta_action, v_dismiss_label,
    v_roles, coalesce(p_send_push, false), coalesce(p_active, true), v_starts, v_expires,
    v_admin_id, v_admin_name, null, pg_catalog.now(), pg_catalog.now(), null
  )
  on conflict (id) do update
    set kind = excluded.kind,
        theme = excluded.theme,
        title = excluded.title,
        subtitle = excluded.subtitle,
        body = excluded.body,
        link_url = excluded.link_url,
        cta_label = excluded.cta_label,
        cta_action = excluded.cta_action,
        dismiss_label = excluded.dismiss_label,
        target_roles = excluded.target_roles,
        send_push = excluded.send_push,
        active = excluded.active,
        starts_at = excluded.starts_at,
        expires_at = excluded.expires_at,
        updated_at = pg_catalog.now(),
        deleted_at = null;

  if coalesce(p_reset_reads, false) then
    delete from public.ward_popup_reads where popup_id = v_id;
  end if;

  if coalesce(p_send_push, false)
     and coalesce(p_active, true)
     and v_starts <= pg_catalog.now() + interval '5 minutes'
     and (v_expires is null or v_expires > pg_catalog.now())
     and (v_prev_notif is null or coalesce(p_reset_reads, false)) then
    v_push_body := left(regexp_replace(v_body, E'[\\r\\n]+', ' · ', 'g'), 180);
    insert into public.notification_events (
      event_type, category, priority, actor_id, title, body, target_url, recipient_scope, dedupe_key, metadata
    ) values (
      'announcement',
      'announcements',
      case when v_kind = 'update' then 'high' else 'normal' end,
      v_admin_id,
      left(case when v_subtitle is not null then v_title || ' · ' || v_subtitle else v_title end, 160),
      v_push_body,
      './#/announcements/' || v_id,
      'announcement_targets',
      'announcement:' || v_id || ':' || floor(extract(epoch from pg_catalog.clock_timestamp()) * 1000)::bigint::text,
      pg_catalog.jsonb_build_object(
        'popup_id', v_id,
        'kind', v_kind,
        'theme', v_theme,
        'target_roles', pg_catalog.to_jsonb(v_roles)
      )
    )
    returning id into v_notif_id;

    update public.ward_popup_messages
      set notification_id = v_notif_id,
          updated_at = pg_catalog.now()
      where id = v_id;

    v_dispatch_required := true;
  end if;

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'id', v_id,
    'notification_id', v_notif_id,
    'dispatch_required', v_dispatch_required
  );
end;
$function$;

grant execute on function public.ward_popup_inbox(uuid) to anon, authenticated, service_role;
grant execute on function public.ward_admin_popup_list(uuid) to anon, authenticated, service_role;
grant execute on function public.ward_admin_popup_upsert(
  uuid, text, text, text, text, text, text, text, text, text,
  text[], boolean, boolean, timestamptz, timestamptz, boolean, text
) to anon, authenticated, service_role;
