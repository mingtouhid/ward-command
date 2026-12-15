-- Ward Sync R2.0.34 — Immediate Discharge Certificate PDF delivery to Office Admin.
-- Stores only the single active/latest generated PDF per discharge episode in
-- private.office_admin_discharge_certificates; subsequent modifications atomically
-- overwrite the previous PDF in place without retaining prior PDF bytes.

create table if not exists private.office_admin_discharge_certificates (
  cert_id text primary key references public.discharge_certificates(id) on delete cascade,
  patient_id text not null references public.patients(id) on delete cascade,
  patient_name text not null,
  age integer,
  sex text,
  hospital_no text,
  mrd_no text,
  admitted_at timestamptz,
  discharged_at timestamptz not null,
  discharge_mode text not null,
  discharge_outcome text,
  file_name text not null,
  pdf_bytes bytea not null,
  byte_size integer not null check (byte_size between 100 and 5242880),
  page_count integer not null default 2 check (page_count between 1 and 50),
  sha256_hex text not null check (sha256_hex ~ '^[a-f0-9]{64}$'),
  content_hash text,
  revision integer not null default 1 check (revision >= 1),
  sent_by text references public.residents(id) on delete set null,
  sent_by_name text,
  downloaded_revision integer not null default 0 check (downloaded_revision >= 0),
  last_downloaded_at timestamptz,
  last_downloaded_by text,
  printed_revision integer not null default 0 check (printed_revision >= 0),
  last_printed_at timestamptz,
  last_printed_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists oa_dcert_patient_episode_uidx
  on private.office_admin_discharge_certificates (patient_id, discharged_at);

create index if not exists oa_dcert_discharged_at_idx
  on private.office_admin_discharge_certificates (discharged_at desc, updated_at desc);

create index if not exists oa_dcert_sent_by_idx
  on private.office_admin_discharge_certificates (sent_by);

alter table private.office_admin_discharge_certificates enable row level security;
alter table private.office_admin_discharge_certificates force row level security;
revoke all on table private.office_admin_discharge_certificates from public, anon, authenticated;
grant all on table private.office_admin_discharge_certificates to service_role;

-- Keep Office Admin certificate metadata/eligibility aligned if a discharge is edited on patients
create or replace function private.oa_dcert_patient_sync_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if coalesce(old.active_status, '') = 'discharged' and old.discharged_at is not null then
    if new.active_status = 'discharged' and coalesce(new.discharge_mode, '') in ('lama', 'transfer') then
      delete from private.office_admin_discharge_certificates
       where patient_id = new.id
         and (discharged_at = old.discharged_at or discharged_at = new.discharged_at);
    elsif new.active_status = 'discharged'
          and new.discharged_at is not null
          and new.discharged_at is distinct from old.discharged_at then
      update private.office_admin_discharge_certificates
         set discharged_at = new.discharged_at
       where patient_id = new.id
         and discharged_at = old.discharged_at;
    end if;
  end if;
  return new;
end;
$function$;

revoke all on function private.oa_dcert_patient_sync_guard() from public, anon, authenticated;

drop trigger if exists oa_dcert_patient_sync_guard_trg on public.patients;
create trigger oa_dcert_patient_sync_guard_trg
  after update of active_status, discharged_at, discharge_mode on public.patients
  for each row execute function private.oa_dcert_patient_sync_guard();

-- Upsert (and overwrite in place without retaining prior PDF bytes) the latest discharge certificate PDF
create or replace function public.ward_office_cert_upsert(
  p_token uuid,
  p_patient_id text,
  p_pdf_base64 text,
  p_meta jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_resident_id text;
  v_role text;
  v_name text;
  v_pid text;
  v_p public.patients%rowtype;
  v_crow public.discharge_certificates%rowtype;
  v_meta jsonb;
  v_cdis timestamptz;
  v_clean_b64 text;
  v_bytes bytea;
  v_byte_len integer;
  v_sha text;
  v_file_name text;
  v_page_count integer;
  v_chash text;
  v_existing private.office_admin_discharge_certificates%rowtype;
  v_rev integer;
  v_upd timestamptz;
begin
  if p_token is null then
    raise exception 'Valid ward session required';
  end if;

  select s.resident_id, pg_catalog.lower(coalesce(r.role, '')), r.display_name
    into v_resident_id, v_role, v_name
  from public.ward_sessions s
  join public.residents r on r.id = s.resident_id
  where s.token = p_token
    and s.expires_at > pg_catalog.now()
    and r.active = true
  limit 1;

  if v_resident_id is null then
    raise exception 'Invalid or expired ward session';
  end if;
  if v_role in ('viewer', 'intern', 'nurse', 'office_admin') then
    raise exception 'This account cannot submit discharge certificates';
  end if;

  v_pid := nullif(pg_catalog.btrim(coalesce(p_patient_id, '')), '');
  if v_pid is null then
    raise exception 'Patient ID is required';
  end if;

  select * into v_p
  from public.patients
  where id = v_pid
  for update;

  if not found then
    raise exception 'Patient not found';
  end if;
  if coalesce(v_p.active_status, '') <> 'discharged' or v_p.discharged_at is null then
    raise exception 'Patient is not discharged';
  end if;
  if coalesce(v_p.discharge_mode, '') in ('lama', 'transfer') then
    raise exception 'No discharge certificate for LAMA or transfer';
  end if;

  v_meta := case when p_meta is not null and pg_catalog.jsonb_typeof(p_meta) = 'object' then p_meta else '{}'::jsonb end;
  if nullif(pg_catalog.btrim(coalesce(v_meta->>'discharged_at', '')), '') is not null then
    v_cdis := (v_meta->>'discharged_at')::timestamptz;
    if pg_catalog.abs(extract(epoch from (v_cdis - v_p.discharged_at))) > 5 then
      raise exception 'Discharge episode changed; refresh and retry';
    end if;
  end if;

  v_clean_b64 := pg_catalog.regexp_replace(coalesce(p_pdf_base64, ''), '\s+', '', 'g');
  if v_clean_b64 = '' then
    raise exception 'Certificate PDF payload is required';
  end if;
  begin
    v_bytes := pg_catalog.decode(v_clean_b64, 'base64');
  exception when others then
    raise exception 'Certificate PDF payload is not valid base64';
  end;

  v_byte_len := pg_catalog.octet_length(v_bytes);
  if v_byte_len < 100 or v_byte_len > 5242880 then
    raise exception 'Certificate PDF size out of bounds (must be 100 B to 5 MB)';
  end if;
  if pg_catalog.substr(v_bytes, 1, 5) <> '\x255044462d'::bytea then
    raise exception 'Payload is not a valid PDF document';
  end if;

  v_sha := pg_catalog.encode(pg_catalog.sha256(v_bytes), 'hex');
  v_page_count := case
    when coalesce(v_meta->>'page_count', '') ~ '^[0-9]{1,2}$'
      then greatest(1, least(50, (v_meta->>'page_count')::integer))
    else 2
  end;
  v_chash := nullif(pg_catalog.left(pg_catalog.btrim(coalesce(v_meta->>'content_hash', '')), 128), '');
  v_file_name := coalesce(
    nullif(pg_catalog.left(pg_catalog.btrim(coalesce(v_meta->>'file_name', '')), 180), ''),
    'Discharge-certificate_' || coalesce(nullif(pg_catalog.regexp_replace(coalesce(v_p.name, 'patient'), '[^A-Za-z0-9_-]+', '-', 'g'), ''), 'patient') || '.pdf'
  );
  if pg_catalog.right(pg_catalog.lower(v_file_name), 4) <> '.pdf' then
    v_file_name := v_file_name || '.pdf';
  end if;

  -- Ensure episode row exists in public.discharge_certificates so cert_id is stable across edits
  select * into v_crow
  from public.discharge_certificates
  where patient_id = v_pid and discharged_at = v_p.discharged_at
  for update;

  if not found then
    insert into public.discharge_certificates (
      id, patient_id, discharged_at, discharge_mode, updated_by, updated_by_name
    )
    values (
      'dc-' || v_pid || '-' || (extract(epoch from v_p.discharged_at) * 1000)::bigint::text,
      v_pid, v_p.discharged_at, coalesce(v_p.discharge_mode, 'advice'), v_resident_id, v_name
    )
    returning * into v_crow;
  end if;

  -- Remove any orphaned duplicate row at the same episode timestamp under another id before upserting
  delete from private.office_admin_discharge_certificates
  where patient_id = v_pid
    and discharged_at = v_p.discharged_at
    and cert_id <> v_crow.id;

  select * into v_existing
  from private.office_admin_discharge_certificates
  where cert_id = v_crow.id
  for update;

  if found
     and v_existing.sha256_hex is not distinct from v_sha
     and v_existing.patient_name is not distinct from v_p.name
     and v_existing.age is not distinct from v_p.age
     and v_existing.sex is not distinct from v_p.sex
     and v_existing.hospital_no is not distinct from v_p.hospital_no
     and v_existing.mrd_no is not distinct from v_p.mrd_no
     and v_existing.admitted_at is not distinct from v_p.admitted_at
     and v_existing.discharged_at is not distinct from v_p.discharged_at
     and v_existing.discharge_mode is not distinct from coalesce(v_p.discharge_mode, 'advice')
     and v_existing.discharge_outcome is not distinct from v_p.discharge_outcome then
    return jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'cert_id', v_crow.id,
      'revision', v_existing.revision,
      'updated_at', v_existing.updated_at
    );
  end if;

  insert into private.office_admin_discharge_certificates (
    cert_id, patient_id, patient_name, age, sex, hospital_no, mrd_no,
    admitted_at, discharged_at, discharge_mode, discharge_outcome,
    file_name, pdf_bytes, byte_size, page_count, sha256_hex, content_hash,
    revision, sent_by, sent_by_name, created_at, updated_at
  )
  values (
    v_crow.id, v_pid, v_p.name, v_p.age, v_p.sex, v_p.hospital_no, v_p.mrd_no,
    v_p.admitted_at, v_p.discharged_at, coalesce(v_p.discharge_mode, 'advice'), v_p.discharge_outcome,
    v_file_name, v_bytes, v_byte_len, v_page_count, v_sha, v_chash,
    1, v_resident_id, v_name, pg_catalog.now(), pg_catalog.now()
  )
  on conflict (cert_id) do update set
    patient_name = excluded.patient_name,
    age = excluded.age,
    sex = excluded.sex,
    hospital_no = excluded.hospital_no,
    mrd_no = excluded.mrd_no,
    admitted_at = excluded.admitted_at,
    discharged_at = excluded.discharged_at,
    discharge_mode = excluded.discharge_mode,
    discharge_outcome = excluded.discharge_outcome,
    file_name = excluded.file_name,
    pdf_bytes = excluded.pdf_bytes,
    byte_size = excluded.byte_size,
    page_count = excluded.page_count,
    sha256_hex = excluded.sha256_hex,
    content_hash = excluded.content_hash,
    revision = private.office_admin_discharge_certificates.revision + 1,
    sent_by = excluded.sent_by,
    sent_by_name = excluded.sent_by_name,
    updated_at = pg_catalog.now()
  returning revision, updated_at into v_rev, v_upd;

  return jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'cert_id', v_crow.id,
    'revision', v_rev,
    'updated_at', v_upd
  );
end;
$function$;

revoke all on function public.ward_office_cert_upsert(uuid, text, text, jsonb) from public;
grant execute on function public.ward_office_cert_upsert(uuid, text, text, jsonb) to anon, authenticated, service_role;

-- Remove an Office Admin certificate only if that discharge episode is no longer certificate-eligible
create or replace function public.ward_office_cert_delete(
  p_token uuid,
  p_patient_id text,
  p_discharged_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_resident_id text;
  v_role text;
  v_pid text;
  v_p public.patients%rowtype;
  v_deleted integer := 0;
begin
  if p_token is null then
    raise exception 'Valid ward session required';
  end if;

  select s.resident_id, pg_catalog.lower(coalesce(r.role, ''))
    into v_resident_id, v_role
  from public.ward_sessions s
  join public.residents r on r.id = s.resident_id
  where s.token = p_token
    and s.expires_at > pg_catalog.now()
    and r.active = true
  limit 1;

  if v_resident_id is null then
    raise exception 'Invalid or expired ward session';
  end if;
  if v_role in ('viewer', 'intern', 'nurse', 'office_admin') then
    raise exception 'This account cannot modify discharge certificates';
  end if;

  v_pid := nullif(pg_catalog.btrim(coalesce(p_patient_id, '')), '');
  if v_pid is null then
    raise exception 'Patient ID is required';
  end if;

  select * into v_p from public.patients where id = v_pid for update;
  if found and coalesce(v_p.active_status, '') = 'discharged' and coalesce(v_p.discharge_mode, '') not in ('lama', 'transfer') then
    return jsonb_build_object('ok', true, 'deleted', 0, 'eligible', true);
  end if;

  with d as (
    delete from private.office_admin_discharge_certificates
    where patient_id = v_pid
      and (p_discharged_at is null or pg_catalog.abs(extract(epoch from (discharged_at - p_discharged_at))) <= 5)
    returning 1
  )
  select count(*)::integer into v_deleted from d;

  return jsonb_build_object('ok', true, 'deleted', v_deleted, 'eligible', false);
end;
$function$;

revoke all on function public.ward_office_cert_delete(uuid, text, timestamptz) from public;
grant execute on function public.ward_office_cert_delete(uuid, text, timestamptz) to anon, authenticated, service_role;

-- Office Admin list (lightweight metadata only; no pdf_bytes in list payload)
create or replace function public.office_admin_list_discharge_certificates(
  p_token uuid,
  p_limit integer default 300
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor text;
  v_lim integer;
  v_rows jsonb;
begin
  v_actor := private.require_office_admin(p_token);
  v_lim := greatest(1, least(500, coalesce(p_limit, 300)));

  select coalesce(pg_catalog.jsonb_agg(sub order by sub.discharged_at desc, sub.updated_at desc), '[]'::jsonb)
    into v_rows
  from (
    select
      c.cert_id,
      c.patient_id,
      c.patient_name,
      c.age,
      c.sex,
      c.hospital_no,
      c.mrd_no,
      c.admitted_at,
      c.discharged_at,
      c.discharge_mode,
      c.discharge_outcome,
      c.file_name,
      c.byte_size,
      c.page_count,
      c.sha256_hex,
      c.revision,
      c.sent_by_name,
      c.downloaded_revision,
      c.last_downloaded_at,
      c.printed_revision,
      c.last_printed_at,
      c.created_at,
      c.updated_at
    from private.office_admin_discharge_certificates c
    order by c.discharged_at desc, c.updated_at desc
    limit v_lim
  ) sub;

  return jsonb_build_object(
    'ok', true,
    'actor', v_actor,
    'server_now', pg_catalog.now(),
    'certificates', v_rows
  );
end;
$function$;

revoke all on function public.office_admin_list_discharge_certificates(uuid, integer) from public;
grant execute on function public.office_admin_list_discharge_certificates(uuid, integer) to anon, authenticated, service_role;

-- Office Admin fetch single latest PDF (and mark download / print action on current revision)
create or replace function public.office_admin_get_discharge_certificate_pdf(
  p_token uuid,
  p_cert_id text,
  p_action text default 'view'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor text;
  v_cid text;
  v_act text;
  v_row private.office_admin_discharge_certificates%rowtype;
begin
  v_actor := private.require_office_admin(p_token);
  v_cid := nullif(pg_catalog.btrim(coalesce(p_cert_id, '')), '');
  if v_cid is null then
    raise exception 'Certificate ID is required';
  end if;

  v_act := pg_catalog.lower(coalesce(nullif(pg_catalog.btrim(coalesce(p_action, '')), ''), 'view'));
  if v_act not in ('view', 'download', 'print') then
    raise exception 'Invalid certificate action';
  end if;

  select * into v_row
  from private.office_admin_discharge_certificates
  where cert_id = v_cid
  for update;

  if not found then
    raise exception 'Discharge certificate PDF not found';
  end if;

  if v_act = 'download' then
    update private.office_admin_discharge_certificates
       set downloaded_revision = greatest(downloaded_revision, revision),
           last_downloaded_at = pg_catalog.now(),
           last_downloaded_by = v_actor
     where cert_id = v_cid
     returning * into v_row;
  elsif v_act = 'print' then
    update private.office_admin_discharge_certificates
       set printed_revision = greatest(printed_revision, revision),
           downloaded_revision = greatest(downloaded_revision, revision),
           last_printed_at = pg_catalog.now(),
           last_printed_by = v_actor
     where cert_id = v_cid
     returning * into v_row;
  end if;

  return jsonb_build_object(
    'ok', true,
    'cert_id', v_row.cert_id,
    'patient_id', v_row.patient_id,
    'patient_name', v_row.patient_name,
    'file_name', v_row.file_name,
    'byte_size', v_row.byte_size,
    'page_count', v_row.page_count,
    'sha256_hex', v_row.sha256_hex,
    'revision', v_row.revision,
    'downloaded_revision', v_row.downloaded_revision,
    'last_downloaded_at', v_row.last_downloaded_at,
    'printed_revision', v_row.printed_revision,
    'last_printed_at', v_row.last_printed_at,
    'updated_at', v_row.updated_at,
    'pdf_base64', pg_catalog.replace(pg_catalog.encode(v_row.pdf_bytes, 'base64'), E'\n', '')
  );
end;
$function$;

revoke all on function public.office_admin_get_discharge_certificate_pdf(uuid, text, text) from public;
grant execute on function public.office_admin_get_discharge_certificate_pdf(uuid, text, text) to anon, authenticated, service_role;
