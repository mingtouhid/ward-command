-- Verification tests for r2_0_32_ward_chat.sql (non-destructive transaction)
begin;

do $$
declare
  v_res_id text;
  v_other_id text;
  v_tok_res uuid := gen_random_uuid();
  v_tok_other uuid := gen_random_uuid();
  v_msg1 text := 'wc_test_m1_' || md5(random()::text);
  v_msg2 text := 'wc_test_m2_' || md5(random()::text);
  v_send jsonb;
  v_react jsonb;
  v_list jsonb;
  v_row jsonb;
  v_other_role text;
begin
  select id into v_res_id from public.residents where active = true and lower(role) = 'resident' limit 1;
  select id, lower(role) into v_other_id, v_other_role from public.residents where active = true and id <> v_res_id limit 1;
  if v_res_id is null or v_other_id is null then
    raise exception 'Need at least two active residents to test Ward Chat';
  end if;

  insert into public.ward_sessions (token, resident_id, role, expires_at)
  values
    (v_tok_res, v_res_id, 'resident', now() + interval '1 hour'),
    (v_tok_other, v_other_id, coalesce(v_other_role, 'resident'), now() + interval '1 hour');

  v_send := public.ward_broadcast_send(v_tok_res, v_msg1, repeat('a', 600), 'everyone', null, null, null);
  if coalesce((v_send->>'ok')::boolean, false) is not true then
    raise exception 'Long Ward Chat message send failed';
  end if;

  v_send := public.ward_broadcast_send(v_tok_other, v_msg2, 'Reply check', 'everyone', null, null, v_msg1);
  if coalesce((v_send->>'ok')::boolean, false) is not true then
    raise exception 'Ward Chat reply send failed';
  end if;

  perform public.ward_broadcast_mark_read(v_tok_other, array[v_msg1]);
  v_react := public.ward_broadcast_react(v_tok_other, v_msg1, '👍');
  if jsonb_array_length(coalesce(v_react->'reactions', '[]'::jsonb)) <> 1 then
    raise exception 'Reaction toggle add failed';
  end if;

  v_list := public.ward_broadcast_list(v_tok_other);
  select value into v_row
  from jsonb_array_elements(v_list->'rows')
  where value->>'id' = v_msg2
  limit 1;
  if v_row is null or (v_row->'reply_preview'->>'id') <> v_msg1 then
    raise exception 'Reply preview missing in ward_broadcast_list';
  end if;

  v_react := public.ward_broadcast_react(v_tok_other, v_msg1, '👍');
  if jsonb_array_length(coalesce(v_react->'reactions', '[]'::jsonb)) <> 0 then
    raise exception 'Reaction toggle remove failed';
  end if;

  perform public.ward_broadcast_delete(v_tok_res, v_msg1);
end $$;

rollback;
