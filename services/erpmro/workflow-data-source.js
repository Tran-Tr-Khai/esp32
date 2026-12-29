import { getDatabaseAssetData } from './database-data-source.js';
import { getMaintenanceData } from './data-source.js';
import { usesPostgresPm } from '../../config/erpmro-pm.config.js';
import { getPmWorkflowRows } from '../../models/erpmro/pm.model.js';

/** Load the PM workflow from its selected source and join it to the ERPMRO catalog. */
export async function getMaintenanceWorkflowData(databaseData = null) {
    if (usesPostgresPm) {
        const [catalog, workflow] = await Promise.all([
            databaseData ? Promise.resolve(databaseData) : getDatabaseAssetData(),
            getPmWorkflowRows()
        ]);
        return { ...catalog, ...workflow };
    }

    const [catalog, loadedWorkflow] = await Promise.all([
        databaseData ? Promise.resolve(databaseData) : getDatabaseAssetData(),
        getMaintenanceData({ includeLegacyParts: false })
    ]);
    const { _workflowStoreIds, ...workflow } = loadedWorkflow;
    const machinesById = new Map(
        catalog.assets_machines.map((machine) => [String(machine.id), machine])
    );
    const machinesByCode = new Map(
        catalog.assets_machines.map((machine) => [String(machine.code).toUpperCase(), machine])
    );
    const workflowMachinesById = new Map(
        workflow.assets_machines.map((machine) => [String(machine.id), machine])
    );
    const createdPlanIds = new Set(_workflowStoreIds?.createdPlanIds || []);
    const createdAssignmentIds = new Set(_workflowStoreIds?.createdAssignmentIds || []);
    const createdOrderIds = new Set(_workflowStoreIds?.createdOrderIds || []);
    const canonicalMachineId = (machineId, isStoredRecord) => {
        const id = String(machineId);
        const directMachine = machinesById.get(id);
        if (isStoredRecord && directMachine) return directMachine.id;
        const sourceMachine = workflowMachinesById.get(id);
        const byCode =
            sourceMachine && machinesByCode.get(String(sourceMachine.code).toUpperCase());
        return sourceMachine ? (byCode?.id ?? null) : (directMachine?.id ?? null);
    };

    const assignments = workflow.maintenance_plan_assignments
        .map((assignment) => {
            const isStoredRecord =
                createdAssignmentIds.has(String(assignment.id)) ||
                createdPlanIds.has(String(assignment.plan_id));
            const machineId = canonicalMachineId(assignment.machine_id, isStoredRecord);
            return machineId == null ? null : { ...assignment, machine_id: machineId };
        })
        .filter(Boolean);
    const orders = workflow.maintenance_work_orders
        .map((order) => {
            const machineId = canonicalMachineId(
                order.machine_id,
                createdOrderIds.has(String(order.id))
            );
            return machineId == null ? null : { ...order, machine_id: machineId };
        })
        .filter(Boolean);
    const workOrderIds = new Set(orders.map((order) => String(order.id)));
    // Fixture part IDs belong to the workflow catalog, not the live inventory.
    const parts = new Map((workflow.parts_items || []).map((item) => [String(item.id), item]));

    return {
        ...catalog,
        maintenance_plans: workflow.maintenance_plans,
        maintenance_plan_assignments: assignments,
        maintenance_plan_steps: workflow.maintenance_plan_steps,
        maintenance_plan_parts: workflow.maintenance_plan_parts,
        maintenance_work_orders: orders,
        maintenance_work_order_parts: (workflow.maintenance_work_order_parts || [])
            .filter((line) => workOrderIds.has(String(line.work_order_id)))
            .map((line) => ({ ...line, part: parts.get(String(line.item_id)) })),
        maintenance_work_order_steps: workflow.maintenance_work_order_steps.filter((step) =>
            workOrderIds.has(String(step.work_order_id))
        )
    };
}
