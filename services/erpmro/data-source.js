import { readFile } from 'node:fs/promises';
import { readCreatedPlans } from './plan-store.js';
import { readWorkOrderChanges } from './work-order-store.js';
import {
    legacyPartsCatalogPath,
    workflowFixturePath
} from '../../config/erpmro-workflow.config.js';

const legacyMachinesUrl = new URL('../../var/erpmro/machines.json', import.meta.url);
const legacyPartsUrl = new URL('../../var/erpmro/parts.json', import.meta.url);
async function readStore(url, fallback) {
    try {
        return JSON.parse(await readFile(url, 'utf8'));
    } catch (error) {
        if (error.code === 'ENOENT') return fallback;
        throw error;
    }
}

async function readRequiredJson(filePath, configurationHint) {
    try {
        return JSON.parse(await readFile(filePath, 'utf8'));
    } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        throw new Error(
            `Required ERPMRO workflow file not found: ${filePath}. Set ${configurationHint}.`,
            { cause: error }
        );
    }
}

async function readLegacyMachines() {
    const stored = await readStore(legacyMachinesUrl, {
        machines: [],
        teams: []
    });
    const teamIds = new Map(
        (stored.teams || []).map((assignment) => [
            Number(assignment.machine_id),
            Number(assignment.team_id)
        ])
    );
    const unusedFields = new Set([
        'parent_machine_id',
        'serial_number',
        'commissioned_at',
        'criticality',
        'operational_status'
    ]);
    return (stored.machines || []).map((machine) => {
        const result = Object.fromEntries(
            Object.entries(machine).filter(([field]) => !unusedFields.has(field))
        );
        if (Array.isArray(result.mock_fields))
            result.mock_fields = result.mock_fields.filter((field) => !unusedFields.has(field));
        if (result.team_id == null && teamIds.has(Number(result.id)))
            result.team_id = teamIds.get(Number(result.id));
        return result;
    });
}

/** Legacy plan/work-order input; other page data is read from PostgreSQL. */
export async function getMaintenanceData({
    includeCreated = true,
    includeLegacyParts = true
} = {}) {
    const [data, storedParts] = await Promise.all([
        readRequiredJson(
            workflowFixturePath,
            'ERPMRO_WORKFLOW_FIXTURE_FILE or ERPMRO_WORKFLOW_DATA_DIR'
        ),
        includeLegacyParts ? readStore(legacyPartsUrl, { items: [] }) : null
    ]);
    const todayParts = Object.fromEntries(
        new Intl.DateTimeFormat('en-US', {
            timeZone: data.meta.timezone || 'Asia/Bangkok',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        })
            .formatToParts(new Date())
            .map((part) => [part.type, part.value])
    );
    const liveDate = `${todayParts.year}-${todayParts.month}-${todayParts.day}`;
    if (liveDate > data.meta.asOfLocalDate) data.meta.asOfLocalDate = liveDate;
    if (includeLegacyParts) {
        const importedParts = await readRequiredJson(
            legacyPartsCatalogPath,
            'ERPMRO_PARTS_CATALOG_FILE or ERPMRO_WORKFLOW_DATA_DIR'
        );
        const importedPartCodes = new Set(
            importedParts.items.map((item) => String(item.code).toUpperCase())
        );
        data.parts_items.push(
            ...importedParts.items.map((item) => ({
                ...item,
                scope: 'MRO',
                source: 'sheet_import',
                is_active: true
            }))
        );
        if (includeCreated) {
            for (const part of storedParts.items || []) {
                const index = data.parts_items.findIndex(
                    (item) => item.code.toUpperCase() === part.code.toUpperCase()
                );
                if (index >= 0)
                    data.parts_items[index] = {
                        ...data.parts_items[index],
                        ...part,
                        id: data.parts_items[index].id
                    };
                else data.parts_items.push(part);
            }
        }
        for (const part of data.parts_items) {
            if (importedPartCodes.has(String(part.code).toUpperCase())) part.scope = 'MRO';
        }
    }
    // Only legacy orders need missing steps reconstructed from their original template.
    const legacySteps = data.maintenance_plan_steps;
    const legacyOrders = new Set(data.maintenance_work_orders.map((order) => order.id));
    data.maintenance_plan_assignments ||= [];
    if (includeCreated) {
        for (const machine of await readLegacyMachines()) {
            const index = data.assets_machines.findIndex(
                (item) => Number(item.id) === Number(machine.id)
            );
            const importedIndex =
                index < 0 && machine.source === 'sheet_import'
                    ? data.assets_machines.findIndex(
                          (item) => item.code.toUpperCase() === machine.code.toUpperCase()
                      )
                    : -1;
            const targetIndex = index >= 0 ? index : importedIndex;
            if (targetIndex >= 0) {
                data.assets_machines[targetIndex] = {
                    ...data.assets_machines[targetIndex],
                    ...machine,
                    id: data.assets_machines[targetIndex].id
                };
            } else data.assets_machines.push(machine);
        }
        const machineTeam = data.assets_teams.find((team) => team.code === 'MACHINE');
        for (const machine of data.assets_machines) {
            if (
                machineTeam &&
                ['sheet_import', 'repair_history'].includes(machine.source) &&
                !machine.team_override &&
                machine.team_id == null
            ) {
                machine.team_id = machineTeam.id;
            }
        }
        const [plans, workOrders] = await Promise.all([readCreatedPlans(), readWorkOrderChanges()]);
        // A saved edit replaces the fixture definition and its children as one unit.
        const overrides = new Set(plans.plans.map((plan) => plan.id));
        data.maintenance_plans = data.maintenance_plans.filter((plan) => !overrides.has(plan.id));
        for (const key of [
            'maintenance_plan_assignments',
            'maintenance_plan_steps',
            'maintenance_plan_parts'
        ])
            data[key] = data[key].filter((row) => !overrides.has(row.plan_id));
        for (const plan of data.maintenance_plans) {
            if (Object.hasOwn(plans.names, plan.id)) plan.name = plans.names[plan.id];
        }
        data.maintenance_plans.push(...plans.plans);
        data.maintenance_plan_assignments.push(...plans.assignments);
        data.maintenance_plan_steps.push(...plans.steps);
        data.maintenance_plan_parts.push(...plans.parts);
        data._workflowStoreIds = {
            createdPlanIds: plans.plans.map((plan) => String(plan.id)),
            createdAssignmentIds: plans.assignments.map((assignment) => String(assignment.id)),
            createdOrderIds: workOrders.orders.map((order) => String(order.id))
        };
        for (const order of workOrders.orders) {
            const index = data.maintenance_work_orders.findIndex((item) => item.id === order.id);
            if (index < 0) data.maintenance_work_orders.push(order);
            else data.maintenance_work_orders[index] = order;
        }
        for (const step of workOrders.steps) {
            const index = data.maintenance_work_order_steps.findIndex(
                (item) => item.id === step.id
            );
            if (index < 0) data.maintenance_work_order_steps.push(step);
            else data.maintenance_work_order_steps[index] = step;
        }
    }
    const assigned = new Set(
        data.maintenance_plan_assignments.map(
            (assignment) => `${assignment.plan_id}|${assignment.machine_id}`
        )
    );
    let assignmentId = Math.max(
        0,
        ...data.maintenance_plan_assignments.map((assignment) => Number(assignment.id) || 0)
    );
    for (const plan of data.maintenance_plans) {
        if (plan.machine_id == null || assigned.has(`${plan.id}|${plan.machine_id}`)) continue;
        data.maintenance_plan_assignments.push({
            id: ++assignmentId,
            plan_id: plan.id,
            machine_id: plan.machine_id,
            first_due_date: plan.first_due_date,
            team_id: plan.team_id,
            status: plan.status
        });
    }
    for (const order of data.maintenance_work_orders) {
        if (!legacyOrders.has(order.id) || order.source !== 'preventive' || order.plan_id == null)
            continue;
        for (const step of legacySteps.filter((item) => item.plan_id === order.plan_id)) {
            if (
                data.maintenance_work_order_steps.some(
                    (item) =>
                        item.work_order_id === order.id &&
                        (item.source_plan_step_id === step.id || item.position === step.position)
                )
            )
                continue;
            data.maintenance_work_order_steps.push({
                id: order.id * 100000 + step.position,
                work_order_id: order.id,
                source_plan_step_id: step.id,
                position: step.position,
                title_snapshot: step.title,
                response_type: step.response_type,
                unit: step.unit,
                is_required: step.is_required,
                result: 'pending',
                measured_value: null,
                note: null,
                performed_by: null,
                performed_by_name: null,
                photo_filename: null,
                performed_at: null,
                is_legacy_missing: true
            });
        }
    }
    return data;
}

export function getAssignedPlans(data, machineId = null) {
    const plansById = new Map(data.maintenance_plans.map((plan) => [String(plan.id), plan]));
    return data.maintenance_plan_assignments
        .filter(
            (assignment) => machineId == null || String(assignment.machine_id) === String(machineId)
        )
        .map((assignment) => {
            const plan = plansById.get(String(assignment.plan_id));
            return plan
                ? {
                      ...plan,
                      ...assignment,
                      id: plan.id,
                      plan_id: plan.id,
                      assignment_id: assignment.id,
                      machine_id: assignment.machine_id,
                      plan_status: plan.status,
                      assignment_status: assignment.status,
                      status: assignment.status === 'approved' ? plan.status : assignment.status
                  }
                : null;
        })
        .filter(Boolean);
}
