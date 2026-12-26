-- R2.0.35: Allow the maker of the current published BDFT to delete it cleanly.
-- Deletes the current bdft_distributions row and its bdft_rows, clears any replaced_by
-- pointer on earlier archived rows, and deletes the queued/sent BDFT notification event.

create or replace function public.ward_bdft_delete(
  p_token uuid,
  p_id text default null
) returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $fn$
declare
  a record;
  d public.bdft_distributions;
  v_target_id text;
begin
  select * into a from public.bdft_actor(p_token);
  if a.actor_role not in ('admin', 'resident') then
    raise exception 'Not authorized to delete bed distribution';
  end if;

  perform pg_advisory_xact_lock(hashtext('ward-bdft-current'));

  select * into d
  from public.bdft_distributions
  where status = 'current'
  for update;

  if not found then
    raise exception 'There is no current distribution to delete';
  end if;

  v_target_id := nullif(btrim(coalesce(p_id, '')), '');
  if v_target_id is not null and d.id <> v_target_id then
    raise exception 'This distribution changed or was already replaced. Reload it.';
  end if;

  if d.created_by <> a.actor_id then
    raise exception 'Only the maker can delete this distribution';
  end if;

  update public.bdft_distributions
    set replaced_by = null,
        replaced_at = null
    where replaced_by = d.id;

  -- Delete header before rows so bdft_rows_lock_finalized permits cleanup even if finalized_at was set.
  delete from public.bdft_distributions where id = d.id;
  delete from public.bdft_rows where distribution_id = d.id;

  delete from public.notification_events
    where event_type = 'bdft'
      and (
        (d.notification_id is not null and id = d.notification_id)
        or dedupe_key = 'bdft:' || d.id
      );

  return jsonb_build_object(
    'ok', true,
    'deletedId', d.id,
    'state', public.ward_bdft_state(p_token)
  );
end;
$fn$;

revoke all on function public.ward_bdft_delete(uuid, text) from public;
grant execute on function public.ward_bdft_delete(uuid, text) to anon, authenticated, service_role;
