-- Rollback for r2_0_37_admin_popup_link.sql
-- Removes link_url column and restores 16-arg ward_admin_popup_upsert & list/inbox RPCs.

drop function if exists public.ward_admin_popup_upsert(
  uuid, text, text, text, text, text, text, text, text, text,
  text[], boolean, boolean, timestamptz, timestamptz, boolean, text
);

alter table public.ward_popup_messages
  drop constraint if exists ward_popup_messages_link_url_check;

alter table public.ward_popup_messages
  drop column if exists link_url;
