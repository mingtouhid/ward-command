-- Ward Sync — Admin-Only Server-Side Push & Popup Messages (Updates, Changelogs, Event Greetings, Notices)
-- Adds:
--   1. public.ward_popup_messages & public.ward_popup_reads (strict RLS, RPC-only access)
--   2. private.ward_resolve_any_session & private.ward_require_admin_session
--   3. Notification event constraint extension for event_type='announcement' / category='announcements' / recipient_scope='announcement_targets'
--   4. User RPCs: ward_popup_inbox, ward_popup_dismiss
--   5. Admin-only RPCs: ward_admin_popup_list, ward_admin_popup_upsert, ward_admin_popup_set_active, ward_admin_popup_delete
--   6. Updated ward_list_notification_inbox to include announcement notifications

create table if not exists public.ward_popup_messages (
  id text primary key,
  kind text not null default 'notice' check (kind in ('update', 'changelog', 'greeting', 'notice')),
  theme text not null default 'auto' check (theme in ('auto', 'teal', 'indigo', 'amber', 'rose', 'festive')),
  title text not null check (length(trim(title)) between 1 and 140),
  subtitle text null check (subtitle is null or length(subtitle) <= 180),
  body text not null default '' check (length(body) <= 3000),
  cta_label text null check (cta_label is null or length(cta_label) <= 40),
  cta_action text null check (
    cta_action is null
    or cta_action in ('none', 'check_update', 'route_broadcast', 'route_bdft', 'route_pgrosters', 'route_facultyrosters', 'route_about')
  ),
  dismiss_label text not null default 'Got it' check (length(trim(dismiss_label)) between 1 and 30),
  target_roles text[] not null default array['admin','resident','consultant','intern','nurse','office_admin']::text[],
  send_push boolean not null default false,
  active boolean not null default true,
  starts_at timestamptz not null default now(),
  expires_at timestamptz null,
  created_by text not null references public.residents(id),
  created_by_name text not null default 'Admin',
  notification_id uuid null references public.notification_events(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz null
);

create index if not exists ward_popup_messages_active_idx
  on public.ward_popup_messages (created_at desc)
  where deleted_at is null and active = true;

create table if not exists public.ward_popup_reads (
  popup_id text not null references public.ward_popup_messages(id) on delete cascade,
  resident_id text not null references public.residents(id) on delete cascade,
  seen_at timestamptz not null default now(),
  dismissed_at timestamptz null,
  primary key (popup_id, resident_id)
);

create index if not exists ward_popup_reads_resident_idx
  on public.ward_popup_reads (resident_id, dismissed_at);

alter table public.ward_popup_messages enable row level security;
alter table public.ward_popup_reads enable row level security;

revoke all on table public.ward_popup_messages from anon, authenticated;
revoke all on table public.ward_popup_reads from anon, authenticated;

alter table public.notification_events
  drop constraint if exists notification_events_event_type_check,
  drop constraint if exists notification_events_category_check,
  drop constraint if exists notification_events_recipient_scope_check,
  drop constraint if exists notification_events_routing_check;

alter table public.notification_events
  add constraint notification_events_event_type_check
  check (event_type = any (array[
    'admission','discharge','transfer','handover','task','ect',
    'critical_status_update','observation','restrain','broadcast',
    'advice','archive','bdft','roster_publish','announcement'
  ])),
  add constraint notification_events_category_check
  check (category = any (array[
    'clinical','handovers','tasks','ect','broadcast','archive','rosters','announcements'
  ])),
  add constraint notification_events_recipient_scope_check
  check (recipient_scope = any (array[
    'active_team','handover','task_assignees','admins','bdft_residents',
    'roster_residents','roster_consultants','announcement_targets'
  ])),
  add constraint notification_events_routing_check
  check (
    ((event_type = any (array['admission','discharge','transfer','critical_status_update','observation','restrain','advice']))
      and category = 'clinical' and recipient_scope = 'active_team')
    or (event_type = 'handover' and category = 'handovers' and recipient_scope = 'handover')
    or (event_type = 'task' and category = 'tasks' and recipient_scope = 'task_assignees')
    or (event_type = 'ect' and category = 'ect' and recipient_scope = 'active_team')
    or (event_type = 'broadcast' and category = 'broadcast' and recipient_scope = 'active_team')
    or (event_type = 'archive' and category = 'archive' and recipient_scope = 'admins')
    or (event_type = 'bdft' and category = 'clinical' and recipient_scope = 'bdft_residents')
    or (event_type = 'roster_publish' and category = 'rosters'
        and recipient_scope = any (array['roster_residents','roster_consultants']))
    or (event_type = 'announcement' and category = 'announcements'
        and recipient_scope = 'announcement_targets')
  );

create or replace function private.ward_resolve_any_session(p_session_token uuid)
returns table(resident_id text, role text, display_name text)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  if p_session_token is null then
    return;
  end if;

  return query
  select
    r.id::text,
    lower(coalesce(r.role, 'resident'))::text,
    coalesce(nullif(btrim(r.display_name), ''), r.username, 'User')::text
  from public.ward_sessions ws
  join public.residents r on r.id = ws.resident_id and coalesce(r.active, true)
  where ws.token = p_session_token
    and ws.expires_at > pg_catalog.now()
    and lower(coalesce(r.role, '')) <> 'office_admin'
  limit 1;
  if found then return; end if;

  return query
  select
    r.id::text,
    lower(coalesce(r.role, 'intern'))::text,
    coalesce(nullif(btrim(r.display_name), ''), r.username, 'Intern')::text
  from public.ward_intern_sessions ws
  join public.residents r on r.id = ws.resident_id and coalesce(r.active, true)
  where ws.token = p_session_token
    and ws.expires_at > pg_catalog.now()
  limit 1;
  if found then return; end if;

  return query
  select
    r.id::text,
    lower(coalesce(r.role, 'nurse'))::text,
    coalesce(nullif(btrim(r.display_name), ''), r.username, 'Nurse')::text
  from public.ward_nurse_sessions ws
  join public.residents r on r.id = ws.resident_id and coalesce(r.active, true)
  where ws.token = p_session_token
    and ws.expires_at > pg_catalog.now()
  limit 1;
  if found then return; end if;

  return query
  select
    r.id::text,
    lower(coalesce(r.role, 'office_admin'))::text,
    coalesce(nullif(btrim(r.display_name), ''), r.username, 'Office Admin')::text
  from private.office_admin_sessions ws
  join public.residents r on r.id = ws.resident_id and coalesce(r.active, true)
  where ws.token = p_session_token
    and ws.expires_at > pg_catalog.now()
    and lower(coalesce(r.role, '')) = 'office_admin'
  limit 1;
end;
$function$;

create or replace function private.ward_require_admin_session(p_session_token uuid)
returns table(resident_id text, display_name text)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_id text;
  v_name text;
begin
  if p_session_token is null then
    raise exception 'Invalid or expired ward session' using errcode = '28000';
  end if;

  select
    r.id::text,
    coalesce(nullif(btrim(r.display_name), ''), r.username, 'Admin')::text
  into v_id, v_name
  from public.ward_sessions ws
  join public.residents r on r.id = ws.resident_id and coalesce(r.active, true)
  where ws.token = p_session_token
    and ws.expires_at > pg_catalog.now()
    and lower(coalesce(r.role, '')) = 'admin'
  limit 1;

  if v_id is null then
    raise exception 'Admin permission required' using errcode = '42501';
  end if;

  resident_id := v_id;
  display_name := v_name;
  return next;
end;
$function$;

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

create or replace function public.ward_popup_dismiss(
  p_session_token uuid,
  p_popup_id text,
  p_dismiss boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_resident_id text;
  v_role text;
  v_seen timestamptz;
  v_dismissed timestamptz;
begin
  select s.resident_id, s.role
    into v_resident_id, v_role
  from private.ward_resolve_any_session(p_session_token) s
  limit 1;

  if v_resident_id is null then
    raise exception 'Invalid or expired ward session' using errcode = '28000';
  end if;

  if nullif(btrim(coalesce(p_popup_id, '')), '') is null then
    raise exception 'Popup id is required';
  end if;

  perform 1
  from public.ward_popup_messages m
  where m.id = p_popup_id
    and m.deleted_at is null
    and (v_role = any(m.target_roles) or v_role = 'admin');
  if not found then
    raise exception 'Announcement not found';
  end if;

  insert into public.ward_popup_reads (popup_id, resident_id, seen_at, dismissed_at)
  values (
    p_popup_id,
    v_resident_id,
    pg_catalog.now(),
    case when coalesce(p_dismiss, true) then pg_catalog.now() else null end
  )
  on conflict (popup_id, resident_id) do update
    set seen_at = coalesce(public.ward_popup_reads.seen_at, pg_catalog.now()),
        dismissed_at = case
          when coalesce(p_dismiss, true) then coalesce(public.ward_popup_reads.dismissed_at, pg_catalog.now())
          else public.ward_popup_reads.dismissed_at
        end
  returning seen_at, dismissed_at into v_seen, v_dismissed;

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'popup_id', p_popup_id,
    'resident_id', v_resident_id,
    'seen_at', v_seen,
    'dismissed_at', v_dismissed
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

create or replace function public.ward_admin_popup_upsert(
  p_session_token uuid,
  p_id text default null,
  p_kind text default 'notice',
  p_theme text default 'auto',
  p_title text default '',
  p_subtitle text default null,
  p_body text default '',
  p_cta_label text default null,
  p_cta_action text default 'none',
  p_dismiss_label text default 'Got it',
  p_target_roles text[] default null,
  p_send_push boolean default false,
  p_active boolean default true,
  p_starts_at timestamptz default null,
  p_expires_at timestamptz default null,
  p_reset_reads boolean default false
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
    id, kind, theme, title, subtitle, body, cta_label, cta_action, dismiss_label,
    target_roles, send_push, active, starts_at, expires_at,
    created_by, created_by_name, notification_id, created_at, updated_at, deleted_at
  ) values (
    v_id, v_kind, v_theme, v_title, v_subtitle, v_body, v_cta_label, v_cta_action, v_dismiss_label,
    v_roles, coalesce(p_send_push, false), coalesce(p_active, true), v_starts, v_expires,
    v_admin_id, v_admin_name, null, pg_catalog.now(), pg_catalog.now(), null
  )
  on conflict (id) do update
    set kind = excluded.kind,
        theme = excluded.theme,
        title = excluded.title,
        subtitle = excluded.subtitle,
        body = excluded.body,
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

create or replace function public.ward_admin_popup_set_active(
  p_session_token uuid,
  p_id text,
  p_active boolean
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_admin_id text;
begin
  select a.resident_id into v_admin_id
  from private.ward_require_admin_session(p_session_token) a
  limit 1;

  update public.ward_popup_messages
    set active = coalesce(p_active, false),
        updated_at = pg_catalog.now()
    where id = p_id
      and deleted_at is null;

  if not found then
    raise exception 'Announcement not found';
  end if;

  return pg_catalog.jsonb_build_object('ok', true, 'id', p_id, 'active', coalesce(p_active, false), 'admin_id', v_admin_id);
end;
$function$;

create or replace function public.ward_admin_popup_delete(
  p_session_token uuid,
  p_id text
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_admin_id text;
begin
  select a.resident_id into v_admin_id
  from private.ward_require_admin_session(p_session_token) a
  limit 1;

  update public.ward_popup_messages
    set active = false,
        deleted_at = pg_catalog.now(),
        updated_at = pg_catalog.now()
    where id = p_id
      and deleted_at is null;

  if not found then
    raise exception 'Announcement not found';
  end if;

  return pg_catalog.jsonb_build_object('ok', true, 'id', p_id, 'deleted', true, 'admin_id', v_admin_id);
end;
$function$;

CREATE OR REPLACE FUNCTION public.ward_list_notification_inbox(p_session_token uuid, p_limit integer DEFAULT 40)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_resident_id text;
  v_role text;
  v_limit integer;
  v_notifications jsonb;
BEGIN
  SELECT ws.resident_id, lower(r.role)
    INTO v_resident_id, v_role
  FROM public.ward_sessions ws
  JOIN public.residents r ON r.id=ws.resident_id
  WHERE ws.token=p_session_token AND ws.expires_at>pg_catalog.now()
  LIMIT 1;

  IF v_resident_id IS NULL THEN
    RAISE EXCEPTION 'Invalid or expired ward session';
  END IF;

  v_limit := greatest(1,least(coalesce(p_limit,40),100));

  SELECT coalesce(pg_catalog.jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC),'[]'::jsonb)
    INTO v_notifications
  FROM (
    SELECT
      e.id,e.event_type,e.category,e.priority,e.patient_id,e.task_id,
      e.handover_id,e.ect_plan_id,e.actor_id,
      coalesce(r.display_name,e.actor_id) AS actor_name,
      e.title,e.body,e.target_url,e.metadata,e.created_at,
      EXISTS (
        SELECT 1 FROM public.notification_deliveries d
        WHERE d.notification_id=e.id
          AND d.resident_id=v_resident_id
          AND d.read_at IS NOT NULL
      ) AS read,
      (
        SELECT min(d.read_at) FROM public.notification_deliveries d
        WHERE d.notification_id=e.id AND d.resident_id=v_resident_id
      ) AS read_at,
      e.created_at AS delivered_at,
      true AS delivered
    FROM public.notification_events e
    LEFT JOIN public.residents r ON r.id=e.actor_id
    WHERE
      (e.held_until IS NULL OR e.held_until<pg_catalog.now())
      AND (e.event_type IS DISTINCT FROM 'bdft' OR v_role IN ('resident','admin','sr'))
      AND (
        e.event_type IS DISTINCT FROM 'roster_publish'
        OR (
          (e.recipient_scope='roster_residents' AND v_role IN ('resident','admin'))
          OR (e.recipient_scope='roster_consultants' AND v_role='consultant')
        )
      )
      AND (
        (e.recipient_scope='active_team' AND v_role IN ('resident','consultant','admin'))
        OR (e.event_type='bdft' AND v_role IN ('resident','admin','sr'))
        OR e.recipient_scope IN ('roster_residents','roster_consultants')
        OR (e.recipient_scope='admins' AND v_role='admin')
        OR (
          e.event_type='announcement'
          AND e.recipient_scope='announcement_targets'
          AND coalesce(e.metadata->'target_roles','[]'::jsonb) ? v_role
        )
        OR (
          e.recipient_scope NOT IN (
            'active_team','bdft_residents','roster_residents','roster_consultants',
            'admins','handover','task_assignees','announcement_targets'
          )
          AND EXISTS (
            SELECT 1 FROM public.notification_deliveries d
            WHERE d.notification_id=e.id AND d.resident_id=v_resident_id
          )
        )
        OR (
          e.recipient_scope='handover'
          AND EXISTS (
            SELECT 1 FROM public.handovers h
            WHERE h.id=e.handover_id
              AND (
                (h.to_id=v_resident_id AND v_role IN ('resident','admin','consultant'))
                OR (
                  h.to_id IS NULL
                  AND h.from_id<>v_resident_id
                  AND v_role IN ('resident','admin')
                )
              )
          )
        )
        OR (
          e.recipient_scope='task_assignees'
          AND EXISTS (
            SELECT 1 FROM public.tasks t
            WHERE t.id=e.task_id AND t.assigned_to=v_resident_id
          )
        )
      )
    ORDER BY e.created_at DESC
    LIMIT v_limit
  ) x;

  RETURN pg_catalog.jsonb_build_object(
    'ok',true,'resident_id',v_resident_id,'notifications',v_notifications
  );
END;
$function$;

revoke all on function private.ward_resolve_any_session(uuid) from public, anon, authenticated;
revoke all on function private.ward_require_admin_session(uuid) from public, anon, authenticated;

grant execute on function public.ward_popup_inbox(uuid) to anon, authenticated, service_role;
grant execute on function public.ward_popup_dismiss(uuid, text, boolean) to anon, authenticated, service_role;
grant execute on function public.ward_admin_popup_list(uuid) to anon, authenticated, service_role;
grant execute on function public.ward_admin_popup_upsert(uuid, text, text, text, text, text, text, text, text, text, text[], boolean, boolean, timestamptz, timestamptz, boolean) to anon, authenticated, service_role;
grant execute on function public.ward_admin_popup_set_active(uuid, text, boolean) to anon, authenticated, service_role;
grant execute on function public.ward_admin_popup_delete(uuid, text) to anon, authenticated, service_role;
