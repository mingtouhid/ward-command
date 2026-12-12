-- Verify R2.0.27: admin ward_bdft_save_setup passes pg_safeupdate (no DELETE without WHERE)
-- and ward_read_ward_state exposes bdft_batch, bdft_short, bdft_order on active residents.
-- Safe to run standalone (rolls back inside transaction).

begin;

do $$
declare
  v_admin_id text;
  v_tok uuid;
  v_people jsonb;
  v_owners jsonb;
  v_res jsonb;
  v_state jsonb;
begin
  select id into v_admin_id
  from public.residents
  where active is true and lower(coalesce(role,'')) in ('admin','sr')
  limit 1;

  if v_admin_id is null then
    raise exception 'Test setup failed: no active admin resident found';
  end if;

  insert into public.ward_sessions(resident_id, role)
  values (v_admin_id, 'admin')
  returning token into v_tok;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id,
    'batch', r.bdft_batch,
    'short', r.bdft_short,
    'order', r.bdft_order
  )), '[]'::jsonb)
  into v_people
  from public.residents r
  where lower(coalesce(r.role,'')) not in ('intern','consultant','viewer','office_admin','nurse');

  select coalesce(jsonb_agg(jsonb_build_object(
    'bedId', o.bed_id,
    'residentId', o.resident_id
  )), '[]'::jsonb)
  into v_owners
  from public.bdft_bed_owners o;

  v_res := public.ward_bdft_save_setup(v_tok, v_people, v_owners);
  if coalesce((v_res->>'ok')::boolean, false) is not true then
    raise exception 'ward_bdft_save_setup failed: %', v_res;
  end if;

  v_state := public.ward_read_ward_state(v_tok);
  if not exists (
    select 1
    from jsonb_array_elements(v_state->'residents') x
    where x ? 'bdft_batch' and x ? 'bdft_short' and x ? 'bdft_order'
  ) then
    raise exception 'ward_read_ward_state missing bdft_batch/bdft_short/bdft_order keys';
  end if;
end $$;

rollback;
