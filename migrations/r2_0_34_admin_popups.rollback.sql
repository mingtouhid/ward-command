-- Rollback for r2_0_34_admin_popups.sql
drop function if exists public.ward_admin_popup_delete(uuid, text);
drop function if exists public.ward_admin_popup_set_active(uuid, text, boolean);
drop function if exists public.ward_admin_popup_upsert(uuid, text, text, text, text, text, text, text, text, text, text[], boolean, boolean, timestamptz, timestamptz, boolean);
drop function if exists public.ward_admin_popup_list(uuid);
drop function if exists public.ward_popup_dismiss(uuid, text, boolean);
drop function if exists public.ward_popup_inbox(uuid);
drop function if exists private.ward_require_admin_session(uuid);
drop function if exists private.ward_resolve_any_session(uuid);

drop table if exists public.ward_popup_reads;
drop table if exists public.ward_popup_messages;

delete from public.notification_events where event_type = 'announcement';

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
    'advice','archive','bdft','roster_publish'
  ])),
  add constraint notification_events_category_check
  check (category = any (array[
    'clinical','handovers','tasks','ect','broadcast','archive','rosters'
  ])),
  add constraint notification_events_recipient_scope_check
  check (recipient_scope = any (array[
    'active_team','handover','task_assignees','admins','bdft_residents',
    'roster_residents','roster_consultants'
  ])),
  add constraint notification_events_routing_check
  check (
    ((event_type = any (array['admission','discharge','transfer','critical_status_update','observation','restrain','advice']))
      and category='clinical' and recipient_scope='active_team')
    or (event_type='handover' and category='handovers' and recipient_scope='handover')
    or (event_type='task' and category='tasks' and recipient_scope='task_assignees')
    or (event_type='ect' and category='ect' and recipient_scope='active_team')
    or (event_type='broadcast' and category='broadcast' and recipient_scope='active_team')
    or (event_type='archive' and category='archive' and recipient_scope='admins')
    or (event_type='bdft' and category='clinical' and recipient_scope='bdft_residents')
    or (event_type='roster_publish' and category='rosters'
        and recipient_scope = any (array['roster_residents','roster_consultants']))
  );
