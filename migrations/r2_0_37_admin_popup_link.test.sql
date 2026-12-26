-- Verification check for r2_0_37_admin_popup_link.sql
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'ward_popup_messages' and column_name = 'link_url'
  ) then
    raise exception 'Missing link_url column on public.ward_popup_messages';
  end if;
end $$;
