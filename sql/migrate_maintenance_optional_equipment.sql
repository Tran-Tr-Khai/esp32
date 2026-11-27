-- Allow plans and their generated jobs to exist without an associated machine.
BEGIN;
ALTER TABLE planning.maintenance_plans ALTER COLUMN machine_id DROP NOT NULL;
ALTER TABLE planning.maintenance_jobs ALTER COLUMN machine_id DROP NOT NULL;
COMMIT;
