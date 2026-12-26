-- Rollback for r2_0_35_bdft_delete.sql
drop function if exists public.ward_bdft_delete(uuid, text);
