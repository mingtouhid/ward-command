-- Rollback for r2_0_38_popup_copy_cta.sql
update public.ward_popup_messages set cta_action = 'none', cta_label = null where cta_action = 'copy_link';
alter table public.ward_popup_messages drop constraint if exists ward_popup_messages_cta_action_check;
alter table public.ward_popup_messages
  add constraint ward_popup_messages_cta_action_check
  check (
    cta_action is null
    or cta_action in ('none', 'check_update', 'route_broadcast', 'route_bdft', 'route_pgrosters', 'route_facultyrosters', 'route_about')
  );
