-- Rollback for r2_0_28_fixed_bed_distribution_setup.sql
DROP FUNCTION IF EXISTS public.ward_admin_save_fixed_beds(uuid, jsonb);
DROP FUNCTION IF EXISTS public.office_admin_save_fixed_beds(uuid, jsonb);
DROP FUNCTION IF EXISTS public.office_admin_read_fixed_beds(uuid);
DROP FUNCTION IF EXISTS private.bdft_replace_fixed_bed_owners(text, jsonb);
