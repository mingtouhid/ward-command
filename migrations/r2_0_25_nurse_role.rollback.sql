-- Rollback for Ward Sync R2.0.25 nurse role migration.
-- Note: fails if any residents row still has role = 'nurse' unless reassigned first.

drop function if exists public.ward_nurse_read_state(uuid);
drop function if exists public.ward_med_actor(uuid);
drop function if exists public.ward_nurse_actor(uuid);
drop table if exists public.ward_nurse_sessions;

drop index if exists public.idx_med_doses_patient_sched;
drop index if exists public.idx_med_doses_recorded_by;
alter table public.medication_doses drop column if exists recorded_at;
alter table public.medication_doses drop column if exists recorded_by;

alter table public.residents drop constraint if exists residents_role_check;
alter table public.residents add constraint residents_role_check
  check (role = any (array['admin'::text, 'resident'::text, 'consultant'::text, 'intern'::text, 'office_admin'::text]));

notify pgrst, 'reload schema';
