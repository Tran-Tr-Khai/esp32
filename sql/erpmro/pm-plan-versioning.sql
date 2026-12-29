-- Preserve schedule boundaries when a PM plan is edited or reassigned.
BEGIN;
ALTER TABLE erpmro.maintenance_plan_assignments
  ADD COLUMN IF NOT EXISTS effective_from date;
ALTER TABLE erpmro.maintenance_plan_assignments
  ADD COLUMN IF NOT EXISTS retired_at date;

UPDATE erpmro.maintenance_plan_assignments
SET effective_from = first_due_date
WHERE effective_from IS NULL;

ALTER TABLE erpmro.maintenance_plan_assignments
  ALTER COLUMN effective_from SET DEFAULT DATE '0001-01-01';
ALTER TABLE erpmro.maintenance_plan_assignments
  ALTER COLUMN effective_from SET NOT NULL;
COMMIT;
