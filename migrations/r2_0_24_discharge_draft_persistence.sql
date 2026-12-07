-- Ward Sync R2.0.24 — durable, patient-scoped discharge form drafts.
-- Drafts are separate from completed discharge_certificates. Only the ward-session RPCs
-- can access them; they are removed atomically when a patient is discharged.

create table if not exists public.discharge_drafts (
  patient_id text primary key references public.patients(id) on delete cascade,
  draft jsonb not null,
  updated_by text not null references public.residents(id),
  updated_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint discharge_drafts_payload_check
    check (jsonb_typeof(draft) = 'object' and pg_column_size(draft) < 131072)
);

alter table public.discharge_drafts enable row level security;
alter table public.discharge_drafts force row level security;
revoke all on table public.discharge_drafts from public, anon, authenticated;
grant all on table public.discharge_drafts to service_role;

create or replace function public.ward_save_discharge_draft(
  p_token uuid,
  p_patient_id text,
  p_draft jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_actor text;
  v_role text;
  v_name text;
  v_status text;
  v_patient_id text;
  v_updated_at timestamptz;
begin
  select s.resident_id, lower(coalesce(r.role,'')), r.display_name
    into v_actor, v_role, v_name
  from public.ward_sessions s
  join public.residents r on r.id=s.resident_id
  where s.token=p_token and s.expires_at>now() and r.active=true
  for update of r;

  if v_actor is null then raise exception 'Invalid or expired ward session'; end if;
  if v_role in ('consultant','viewer','intern','office_admin') then
    raise exception 'This role cannot save discharge drafts';
  end if;

  v_patient_id := nullif(btrim(coalesce(p_patient_id,'')),'');
  if v_patient_id is null then raise exception 'Patient is required'; end if;
  if p_draft is null or jsonb_typeof(p_draft) <> 'object'
     or pg_column_size(p_draft) >= 131072 then
    raise exception 'Discharge draft is invalid or too large';
  end if;
  if nullif(btrim(coalesce(p_draft->>'patientId','')),'') is distinct from v_patient_id then
    raise exception 'Draft patient does not match the selected patient';
  end if;

  select active_status into v_status
  from public.patients
  where id=v_patient_id
  for update;
  if not found then raise exception 'Patient not found'; end if;
  if coalesce(v_status,'') not in ('admitted','observation') then
    raise exception 'Discharge drafts can only be saved for an active patient';
  end if;

  insert into public.discharge_drafts(
    patient_id, draft, updated_by, updated_by_name, created_at, updated_at
  ) values (
    v_patient_id, p_draft, v_actor, v_name, now(), now()
  )
  on conflict (patient_id) do update set
    draft=excluded.draft,
    updated_by=excluded.updated_by,
    updated_by_name=excluded.updated_by_name,
    updated_at=now()
  returning updated_at into v_updated_at;

  return jsonb_build_object(
    'ok', true,
    'patient_id', v_patient_id,
    'draft', p_draft,
    'updated_at', v_updated_at
  );
end
$function$;

revoke all on function public.ward_save_discharge_draft(uuid,text,jsonb) from public;
grant execute on function public.ward_save_discharge_draft(uuid,text,jsonb)
  to anon, authenticated, service_role;

create or replace function public.ward_get_discharge_draft(
  p_token uuid,
  p_patient_id text
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_actor text;
  v_role text;
  v_patient_id text;
  v_status text;
  v_draft jsonb;
  v_updated_at timestamptz;
begin
  select s.resident_id, lower(coalesce(r.role,''))
    into v_actor, v_role
  from public.ward_sessions s
  join public.residents r on r.id=s.resident_id
  where s.token=p_token and s.expires_at>now() and r.active=true;

  if v_actor is null then raise exception 'Invalid or expired ward session'; end if;
  if v_role in ('consultant','viewer','intern','office_admin') then
    raise exception 'This role cannot load discharge drafts';
  end if;

  v_patient_id := nullif(btrim(coalesce(p_patient_id,'')),'');
  if v_patient_id is null then raise exception 'Patient is required'; end if;

  select active_status into v_status
  from public.patients
  where id=v_patient_id;
  if not found then raise exception 'Patient not found'; end if;

  if coalesce(v_status,'') not in ('admitted','observation') then
    return jsonb_build_object('ok', true, 'patient_id', v_patient_id, 'draft', null);
  end if;

  select d.draft, d.updated_at
    into v_draft, v_updated_at
  from public.discharge_drafts d
  where d.patient_id=v_patient_id;

  return jsonb_build_object(
    'ok', true,
    'patient_id', v_patient_id,
    'draft', v_draft,
    'updated_at', v_updated_at
  );
end
$function$;

revoke all on function public.ward_get_discharge_draft(uuid,text) from public;
grant execute on function public.ward_get_discharge_draft(uuid,text)
  to anon, authenticated, service_role;

-- Ensure a saved draft cannot remain attached to a patient after the successful
-- discharge transaction. The trigger runs in the same transaction as the status change.
create or replace function public.ward_delete_discharge_draft_after_discharge()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  if new.active_status='discharged'
     and old.active_status is distinct from 'discharged' then
    delete from public.discharge_drafts where patient_id=new.id;
  end if;
  return new;
end
$function$;

revoke all on function public.ward_delete_discharge_draft_after_discharge() from public, anon, authenticated;

drop trigger if exists patients_delete_discharge_draft on public.patients;
create trigger patients_delete_discharge_draft
  after update of active_status on public.patients
  for each row
  execute function public.ward_delete_discharge_draft_after_discharge();

notify pgrst, 'reload schema';
