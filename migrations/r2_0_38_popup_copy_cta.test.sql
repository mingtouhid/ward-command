-- Verification check for r2_0_38_popup_copy_cta.sql
do $$
declare
  v_def text;
begin
  select pg_get_constraintdef(oid) into v_def
  from pg_constraint
  where conrelid = 'public.ward_popup_messages'::regclass
    and conname = 'ward_popup_messages_cta_action_check';

  if coalesce(v_def, '') !~ 'copy_link' then
    raise exception 'Missing copy_link in ward_popup_messages_cta_action_check: %', v_def;
  end if;
end $$;
