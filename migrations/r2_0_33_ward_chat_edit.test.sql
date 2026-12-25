-- Verification test for r2_0_33_ward_chat_edit.sql (rolled back)
begin;

do $$
declare
  v_res_id text;
  v_tok uuid := gen_random_uuid();
  v_msg text := 'wc_edit_test_' || md5(random()::text);
  v_edit jsonb;
  v_list jsonb;
  v_row jsonb;
begin
  select id into v_res_id from public.residents where active = true and lower(role) = 'resident' limit 1;
  if v_res_id is null then raise exception 'Need active resident'; end if;

  insert into public.ward_sessions (token, resident_id, role, expires_at)
  values (v_tok, v_res_id, 'resident', now() + interval '1 hour');

  perform public.ward_broadcast_send(v_tok, v_msg, 'Original text', 'everyone', null, null, null);
  v_edit := public.ward_broadcast_edit(v_tok, v_msg, 'Edited text', null, null);
  if coalesce((v_edit->>'ok')::boolean, false) is not true then
    raise exception 'ward_broadcast_edit failed';
  end if;

  v_list := public.ward_broadcast_list(v_tok);
  select value into v_row from jsonb_array_elements(v_list->'rows') where value->>'id' = v_msg limit 1;
  if v_row is null or v_row->>'body' <> 'Edited text' or nullif(v_row->>'edited_at', '') is null then
    raise exception 'Edited body or edited_at missing in ward_broadcast_list';
  end if;

  perform public.ward_broadcast_delete(v_tok, v_msg);
end $$;

rollback;
