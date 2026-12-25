-- Rollback for r2_0_33_ward_chat_edit.sql

drop function if exists public.ward_broadcast_edit(uuid, text, text, text, text);
alter table public.ward_broadcasts drop column if exists edited_at;
