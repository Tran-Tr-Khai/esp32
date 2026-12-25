-- Existing empty PM schema only. Never discard production records.
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE erpmro.maintenance_plans, erpmro.maintenance_plan_assignments,
  erpmro.maintenance_plan_steps, erpmro.maintenance_plan_parts,
  erpmro.maintenance_work_orders, erpmro.maintenance_work_order_steps,
  erpmro.maintenance_work_order_parts, erpmro.maintenance_work_order_events
  IN ACCESS EXCLUSIVE MODE;

DO $pm$
BEGIN
  IF EXISTS (SELECT FROM erpmro.maintenance_plans)
    OR EXISTS (SELECT FROM erpmro.maintenance_plan_assignments)
    OR EXISTS (SELECT FROM erpmro.maintenance_plan_steps)
    OR EXISTS (SELECT FROM erpmro.maintenance_plan_parts)
    OR EXISTS (SELECT FROM erpmro.maintenance_work_orders)
    OR EXISTS (SELECT FROM erpmro.maintenance_work_order_steps)
    OR EXISTS (SELECT FROM erpmro.maintenance_work_order_parts)
    OR EXISTS (SELECT FROM erpmro.maintenance_work_order_events)
  THEN
    RAISE EXCEPTION 'PM tables contain data. Migration cancelled.';
  END IF;
END
$pm$;

DROP TABLE erpmro.maintenance_work_order_parts, erpmro.maintenance_work_order_events;
ALTER TABLE erpmro.maintenance_plan_assignments
  DROP COLUMN effective_from, DROP COLUMN effective_to, DROP COLUMN assignee_id;
ALTER TABLE erpmro.maintenance_plan_steps DROP COLUMN instruction;
ALTER TABLE erpmro.maintenance_plan_parts DROP COLUMN note;
ALTER TABLE erpmro.maintenance_work_order_steps DROP COLUMN instruction_snapshot;
ALTER TABLE erpmro.maintenance_work_orders
  DROP COLUMN code, DROP COLUMN source, DROP COLUMN original_due_date,
  DROP COLUMN due_date, DROP COLUMN priority, DROP COLUMN assignee_id,
  DROP COLUMN started_at, DROP COLUMN verified_at, DROP COLUMN verified_by,
  DROP COLUMN cancel_reason;
CREATE INDEX maintenance_wo_dashboard_idx
  ON erpmro.maintenance_work_orders(machine_id, scheduled_for, status);
COMMIT;
