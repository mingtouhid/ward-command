-- Rollback for r2_0_29_office_admin_discharge_certificates
drop trigger if exists oa_dcert_patient_sync_guard_trg on public.patients;
drop function if exists private.oa_dcert_patient_sync_guard();
drop function if exists public.office_admin_get_discharge_certificate_pdf(uuid, text, text);
drop function if exists public.office_admin_list_discharge_certificates(uuid, integer);
drop function if exists public.ward_office_cert_delete(uuid, text, timestamptz);
drop function if exists public.ward_office_cert_upsert(uuid, text, text, jsonb);
drop table if exists private.office_admin_discharge_certificates;
