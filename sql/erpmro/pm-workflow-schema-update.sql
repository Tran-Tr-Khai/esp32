-- Upgrade an existing ERPMRO PM schema to match the current JSON workflow fields.
-- Apply once on PostgreSQL deployments before setting ERPMRO_PM_SOURCE=postgres.
BEGIN;

ALTER TABLE erpmro.maintenance_plans
  ALTER COLUMN name TYPE character varying(200);

ALTER TABLE erpmro.maintenance_work_order_steps
  ADD COLUMN IF NOT EXISTS unit character varying(30),
  ADD COLUMN IF NOT EXISTS performed_by_name text,
  ADD COLUMN IF NOT EXISTS photo_filename text;

COMMIT;
