-- Rollback for r2_0_26_nurse_bdft_resident_exclusion.sql:
-- Function-only replacements can be reverted by re-applying the prior CREATE OR REPLACE FUNCTION definitions
-- from git history / r2_0_25_nurse_role.sql if needed.
select 'rollback r2_0_26_nurse_bdft_resident_exclusion requires prior function definitions if reverting' as note;
