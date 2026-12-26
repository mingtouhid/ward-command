-- Verification test for r2_0_36_ward_chat_reaction_names.sql
do $$
declare
  v_tok text;
  v_msg text := 'test_rx_msg_' || md5(clock_timestamp()::text);
  v_res_id text;
  v_res_name text;
  v_react jsonb;
  v_list jsonb;
  v_hit jsonb;
begin
  select ws.token::text, r.id, coalesce(nullif(btrim(r.display_name), ''), r.username, 'Member')
    into v_tok, v_res_id, v_res_name
  from public.ward_sessions ws
  join public.residents r on r.id = ws.resident_id and r.active is not false
  where ws.expires_at > now()
  limit 1;

  if v_tok is null then
    raise notice 'No active session found; skipped live verification';
    return;
  end if;

  perform public.ward_broadcast_send(v_tok::uuid, v_msg, 'Reaction test message', 'everyone', null, null, null);
  v_react := public.ward_broadcast_react(v_tok::uuid, v_msg, '👍');

  if coalesce(v_react #>> '{reactions,0,users,0,name}', '') <> v_res_name then
    raise exception 'Expected reactor name % in ward_broadcast_react, got %', v_res_name, v_react;
  end if;

  v_list := public.ward_broadcast_list(v_tok::uuid);
  select elem into v_hit
  from jsonb_array_elements(v_list -> 'rows') elem
  where elem ->> 'id' = v_msg
  limit 1;

  if coalesce(v_hit #>> '{reactions,0,users,0,name}', '') <> v_res_name then
    raise exception 'Expected reactor name % in ward_broadcast_list, got %', v_res_name, v_hit;
  end if;

  perform public.ward_broadcast_delete(v_tok::uuid, v_msg);
end $$;
