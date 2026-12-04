-- Ward Sync R2.0.18 — Medico-legal document archive.
-- Metadata is private to the Edge Function service role. File bytes live in a private
-- Supabase Storage bucket created through the Storage API by the Edge Function.
-- Completed records are append-only; patient rows cannot be deleted while referenced. Staff IDs/names are retained as immutable audit snapshots.

begin;

create table if not exists public.ml_case_documents (
  id uuid primary key,
  patient_id text not null references public.patients(id) on delete restrict,
  storage_path text not null unique,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  document_type text not null check (document_type in (
    'mlc', 'police_report', 'consent', 'court_order', 'referral', 'other'
  )),
  reference_number text check (reference_number is null or char_length(reference_number) <= 100),
  page_count integer not null check (page_count between 1 and 200),
  size_bytes bigint not null check (size_bytes between 1 and 20971520),
  sha256_hex text not null check (sha256_hex ~ '^[a-f0-9]{64}$'),
  content_type text not null default 'application/pdf' check (content_type = 'application/pdf'),
  uploaded_by text not null,
  uploaded_by_name text not null,
  status text not null default 'pending' check (status in ('pending', 'stored', 'deletion_pending', 'deleted')),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  retention_until timestamptz not null default (now() + interval '20 years'),
  deletion_requested_at timestamptz,
  deletion_requested_by text,
  deletion_requested_by_name text,
  deletion_reason text,
  deleted_at timestamptz,
  deleted_by text,
  deleted_by_name text,
  constraint ml_case_documents_storage_path_format
    check (storage_path ~ '^cases/[A-Za-z0-9_-]+/[A-Za-z0-9_-]+[.]pdf$'),
  constraint ml_case_documents_completion_state
    check (
      (status = 'pending' and completed_at is null and deletion_requested_at is null and deleted_at is null) or
      (status = 'stored' and completed_at is not null and deletion_requested_at is null and deleted_at is null) or
      (status = 'deletion_pending' and completed_at is not null and deletion_requested_at is not null and
        deletion_requested_by is not null and deletion_requested_by_name is not null and
        char_length(btrim(coalesce(deletion_reason, ''))) >= 20 and deleted_at is null) or
      (status = 'deleted' and completed_at is not null and deletion_requested_at is not null and
        deletion_requested_by is not null and deletion_requested_by_name is not null and
        char_length(btrim(coalesce(deletion_reason, ''))) >= 20 and deleted_at is not null and
        deleted_by is not null and deleted_by_name is not null)
    )
);

create index if not exists ml_case_documents_patient_created_idx
  on public.ml_case_documents (patient_id, created_at desc);

create table if not exists public.ml_case_document_events (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.ml_case_documents(id) on delete restrict,
  patient_id text not null references public.patients(id) on delete restrict,
  event_type text not null check (event_type in (
    'upload_initiated', 'upload_completed', 'list_view', 'download_link_issued',
    'deletion_requested', 'deletion_retry_requested', 'deletion_failed', 'deletion_completed'
  )),
  actor_id text not null,
  actor_name text not null,
  deletion_reason text check (deletion_reason is null or char_length(btrim(deletion_reason)) between 1 and 500),
  created_at timestamptz not null default now()
);

create index if not exists ml_case_document_events_document_time_idx
  on public.ml_case_document_events (document_id, created_at desc);

alter table public.ml_case_documents enable row level security;
alter table public.ml_case_document_events enable row level security;

revoke all on table public.ml_case_documents from public, anon, authenticated;
revoke all on table public.ml_case_document_events from public, anon, authenticated;
grant all on table public.ml_case_documents to service_role;
grant all on table public.ml_case_document_events to service_role;

drop policy if exists ml_case_documents_deny_direct_access on public.ml_case_documents;
create policy ml_case_documents_deny_direct_access
  on public.ml_case_documents
  for all to public
  using (false)
  with check (false);

drop policy if exists ml_case_document_events_deny_direct_access on public.ml_case_document_events;
create policy ml_case_document_events_deny_direct_access
  on public.ml_case_document_events
  for all to public
  using (false)
  with check (false);

create or replace function public.ml_case_document_immutable_guard()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public
as $guard$
begin
  if tg_op = 'INSERT' then
    if new.retention_until < new.created_at + interval '20 years' then
      raise exception 'Medico-legal records must have a minimum 20-year retention date';
    end if;
    if new.status <> 'pending' then
      raise exception 'New medico-legal documents must start in pending state';
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    raise exception 'Document metadata is retained as an immutable audit tombstone';
  end if;

  if (
    new.id, new.patient_id, new.storage_path, new.title, new.document_type,
    new.reference_number, new.page_count, new.size_bytes, new.sha256_hex,
    new.content_type, new.uploaded_by, new.uploaded_by_name, new.created_at,
    new.retention_until
  ) is distinct from (
    old.id, old.patient_id, old.storage_path, old.title, old.document_type,
    old.reference_number, old.page_count, old.size_bytes, old.sha256_hex,
    old.content_type, old.uploaded_by, old.uploaded_by_name, old.created_at,
    old.retention_until
  ) then
    raise exception 'Medico-legal document identity and upload metadata are immutable';
  end if;

  if old.status = 'pending' and new.status = 'stored' then
    if new.completed_at is null or
       new.deletion_requested_at is not null or new.deletion_requested_by is not null or
       new.deletion_requested_by_name is not null or new.deletion_reason is not null or
       new.deleted_at is not null or new.deleted_by is not null or new.deleted_by_name is not null then
      raise exception 'Invalid document upload completion transition';
    end if;
    return new;
  end if;

  if old.status = 'stored' and new.status = 'deletion_pending' then
    if new.completed_at is distinct from old.completed_at or
       new.deletion_requested_at is null or new.deletion_requested_by is null or
       new.deletion_requested_by_name is null or
       char_length(btrim(coalesce(new.deletion_reason, ''))) < 20 or
       char_length(btrim(new.deletion_reason)) > 500 or
       new.deleted_at is not null or new.deleted_by is not null or new.deleted_by_name is not null then
      raise exception 'A deletion request requires a reason of at least 20 characters';
    end if;
    return new;
  end if;

  if old.status = 'deletion_pending' and new.status = 'deleted' then
    if new.completed_at is distinct from old.completed_at or
       new.deletion_requested_at is distinct from old.deletion_requested_at or
       new.deletion_requested_by is distinct from old.deletion_requested_by or
       new.deletion_requested_by_name is distinct from old.deletion_requested_by_name or
       new.deletion_reason is distinct from old.deletion_reason or
       new.deleted_at is null or new.deleted_by is null or new.deleted_by_name is null then
      raise exception 'Invalid document deletion completion transition';
    end if;
    return new;
  end if;

  raise exception 'Only upload completion and explicitly audited deletion transitions are allowed';
end;
$guard$;

drop trigger if exists ml_case_documents_immutable on public.ml_case_documents;
create trigger ml_case_documents_immutable
  before insert or update or delete on public.ml_case_documents
  for each row execute function public.ml_case_document_immutable_guard();

create or replace function public.ml_case_document_events_immutable_guard()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public
as $guard$
begin
  raise exception 'Medico-legal document audit events are append-only';
end;
$guard$;

drop trigger if exists ml_case_document_events_immutable on public.ml_case_document_events;
create trigger ml_case_document_events_immutable
  before update or delete on public.ml_case_document_events
  for each row execute function public.ml_case_document_events_immutable_guard();

comment on table public.ml_case_documents is
  'Immutable identity metadata with strictly constrained upload/deletion state transitions for scanned medico-legal patient documents. Removed files retain a permanent database tombstone and audit trail. Binary files are stored in the private ml-case-documents Storage bucket.';
comment on column public.ml_case_documents.retention_until is
  'Minimum retention end date: 20 years after record creation.';
comment on table public.ml_case_document_events is
  'Append-only audit trail for ML document upload, listing, download-link issuance and explicitly requested manual deletion attempts.';

commit;
