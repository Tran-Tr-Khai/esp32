import { createDomainError } from './domain-error.js';
import { isValidIsoDate } from './date-utils.js';
import { readJsonFile, updateJsonFile } from './json-file-store.js';
import { isMaintenanceEligible } from './machine-store.js';
import { workflowStorageDirectoryUrl } from '../../config/erpmro-storage.config.js';
import { usesPostgresPm } from '../../config/erpmro-pm.config.js';
import { savePmPlan } from '../../models/erpmro/pm.model.js';

const storeUrl = new URL('plans.json', workflowStorageDirectoryUrl);
const legacyStoreUrl = new URL('../../var/erpmro/plans.json', import.meta.url);
const emptyPlanStore = () => ({ plans: [], assignments: [], steps: [], parts: [] });

export async function readCreatedPlans(fileUrl = storeUrl) {
    const fallback =
        String(fileUrl) === String(storeUrl)
            ? () => readJsonFile(legacyStoreUrl, emptyPlanStore)
            : emptyPlanStore;
    const stored = await readJsonFile(fileUrl, fallback);
    return {
        names: stored.names || {},
        plans: Array.isArray(stored.plans) ? stored.plans : [],
        assignments: Array.isArray(stored.assignments) ? stored.assignments : [],
        steps: Array.isArray(stored.steps) ? stored.steps : [],
        parts: Array.isArray(stored.parts) ? stored.parts : []
    };
}

function updatePlanStore(fileUrl, update) {
    const fallback =
        String(fileUrl) === String(storeUrl)
            ? () => readJsonFile(legacyStoreUrl, emptyPlanStore)
            : emptyPlanStore;
    return updateJsonFile(fileUrl, fallback, (stored) => {
        for (const key of ['plans', 'assignments', 'steps', 'parts']) {
            if (!Array.isArray(stored[key])) stored[key] = [];
        }
        return update(stored);
    });
}

export function validatePlanDraft(input, data, defaultMachineId, previousDue, previousParts = []) {
    const machineIds = [
        ...new Set(
            (Array.isArray(input.machineIds) ? input.machineIds : [defaultMachineId])
                .map((value) => String(value).trim())
                .filter(Boolean)
        )
    ];
    const machines = machineIds.map((id) =>
        data.assets_machines.find(
            (machine) => String(machine.id) === id && isMaintenanceEligible(machine)
        )
    );
    if (!machines.length || machines.some((machine) => !machine))
        throw createDomainError('Chọn ít nhất một thiết bị MRO đang hoạt động.');

    const name = String(input.name || '').trim();
    const taskType = String(input.taskType || 'inspection');
    const unit = String(input.frequencyUnit || '');
    const interval = Number(input.frequencyInterval);
    const due = String(input.firstDueDate || '');
    const checklist = String(input.checklist || '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
    if (!name || name.length > 200) throw createDomainError('Tên kế hoạch cần từ 1 đến 200 ký tự.');
    if (!['inspection', 'service', 'replacement'].includes(taskType))
        throw createDomainError('Loại công việc không hợp lệ.');
    if (!['day', 'week', 'month', 'year'].includes(unit))
        throw createDomainError('Chu kỳ không hợp lệ.');
    if (!Number.isInteger(interval) || interval < 1 || interval > 365)
        throw createDomainError('Khoảng chu kỳ cần từ 1 đến 365.');
    if (!isValidIsoDate(due)) throw createDomainError('Ngày đến hạn đầu tiên không hợp lệ.');
    if (due !== previousDue && due < data.meta.asOfLocalDate)
        throw createDomainError('Ngày đến hạn đầu tiên không được trước ngày dữ liệu hiện tại.');
    if (
        !checklist.length ||
        checklist.length > 30 ||
        checklist.some((line) => [...line].length > 240)
    )
        throw createDomainError('Checklist cần 1 đến 30 dòng, mỗi dòng không quá 240 ký tự.');

    const oldParts = Array.isArray(previousParts)
        ? previousParts
        : previousParts == null
          ? []
          : [{ item_id: previousParts }];
    const requestedParts = Array.isArray(input.parts)
        ? input.parts
        : Object.hasOwn(input, 'partId')
          ? input.partId
              ? [{ itemId: input.partId, quantity: input.partQuantity }]
              : []
          : oldParts.map((part) => ({ itemId: part.item_id, quantity: part.quantity_expected }));
    if (requestedParts.length > 50)
        throw createDomainError('Một kế hoạch chỉ được gán tối đa 50 loại phụ tùng.');
    const previousPartIds = new Set(oldParts.map((part) => Number(part.item_id)));
    const seenPartIds = new Set();
    const parts = requestedParts.map((item) => {
        const itemId = Number(item?.itemId ?? item?.item_id);
        const quantityExpected = Number(item?.quantity ?? item?.quantityExpected);
        if (
            !Number.isInteger(itemId) ||
            itemId <= 0 ||
            (!previousPartIds.has(itemId) &&
                !data.parts_items.some((part) => Number(part.id) === itemId))
        ) {
            throw createDomainError('Phụ tùng không hợp lệ.');
        }
        if (seenPartIds.has(itemId)) throw createDomainError('Không thể chọn trùng phụ tùng.');
        if (!Number.isFinite(quantityExpected) || quantityExpected <= 0 || quantityExpected > 100000)
            throw createDomainError('Số lượng phụ tùng không hợp lệ.');
        seenPartIds.add(itemId);
        return { itemId, quantity: quantityExpected };
    });

    return { machines, name, taskType, unit, interval, due, checklist, parts };
}

export async function savePlan(input, baseData, defaultMachineId, fileUrl = storeUrl) {
    const editing = input.planId != null;
    const previous = editing
        ? baseData.maintenance_plans.find((plan) => Number(plan.id) === Number(input.planId))
        : null;
    if (editing && previous?.status !== 'approved')
        throw createDomainError('Không tìm thấy kế hoạch PM.', 404);
    if (editing && Number(previous.revision || 1) !== Number(input.revision))
        throw createDomainError('Kế hoạch đã thay đổi. Vui lòng tải lại trang.', 409);

    const planId = editing ? Number(previous.id) : null;
    const assignments = editing
        ? baseData.maintenance_plan_assignments.filter((row) => Number(row.plan_id) === planId)
        : [];
    const steps = editing
        ? baseData.maintenance_plan_steps.filter((row) => Number(row.plan_id) === planId)
        : [];
    const parts = editing
        ? baseData.maintenance_plan_parts.filter((row) => Number(row.plan_id) === planId)
        : [];
    const previousDue = assignments.find((row) => row.status === 'approved')?.first_due_date;
    const draft = validatePlanDraft(
        input,
        baseData,
        defaultMachineId,
        previousDue,
        parts
    );

    if (usesPostgresPm) return savePmPlan({ input, draft });

    return updatePlanStore(fileUrl, (stored) => {
        const id = editing
            ? planId
            : Math.max(
                  0,
                  ...baseData.maintenance_plans.map((plan) => Number(plan.id) || 0),
                  ...stored.plans.map((plan) => Number(plan.id) || 0)
              ) + 1;
        const current = stored.plans.find((plan) => Number(plan.id) === id) || previous;
        if (editing && Number(current.revision || 1) !== Number(input.revision))
            throw createDomainError('Kế hoạch đã thay đổi. Vui lòng tải lại trang.', 409);

        if (editing) {
            stored.plans = stored.plans.filter((plan) => Number(plan.id) !== id);
            for (const key of ['assignments', 'steps', 'parts'])
                stored[key] = stored[key].filter((row) => Number(row.plan_id) !== id);
            if (stored.names) delete stored.names[id];
        }

        const plan = {
            created_at: previous?.created_at || new Date().toISOString(),
            updated_at: new Date().toISOString(),
            id,
            code: previous?.code || `PM-${id}`,
            name: draft.name,
            task_type: draft.taskType,
            frequency_unit: draft.unit,
            frequency_interval: draft.interval,
            status: 'approved',
            revision: editing ? Number(input.revision) + 1 : 1
        };
        stored.plans.push(plan);

        let assignmentId = Math.max(
            0,
            ...baseData.maintenance_plan_assignments.map((row) => Number(row.id) || 0),
            ...stored.assignments.map((row) => Number(row.id) || 0)
        );
        const selectedMachineIds = new Set(draft.machines.map((machine) => Number(machine.id)));
        for (const old of assignments) {
            if (!selectedMachineIds.has(Number(old.machine_id)))
                stored.assignments.push({ ...old, status: 'retired' });
        }
        for (const machine of draft.machines) {
            const old = assignments.find(
                (assignment) => Number(assignment.machine_id) === Number(machine.id)
            );
            stored.assignments.push({
                id: old?.id ?? ++assignmentId,
                plan_id: id,
                machine_id: machine.id,
                first_due_date: old && draft.due === previousDue ? old.first_due_date : draft.due,
                team_id: old?.team_id ?? machine.team_id ?? null,
                status: 'approved'
            });
        }

        let stepId = Math.max(
            0,
            ...baseData.maintenance_plan_steps.map((row) => Number(row.id) || 0),
            ...stored.steps.map((row) => Number(row.id) || 0)
        );
        draft.checklist.forEach((title, index) => {
            const position = index + 1;
            const old = steps.find((step) => Number(step.position) === position);
            stored.steps.push({
                id: old?.id ?? ++stepId,
                plan_id: id,
                position,
                title,
                response_type: old?.response_type ?? 'check',
                unit: old?.unit ?? null,
                is_required: old?.is_required ?? true
            });
        });
        for (const part of draft.parts) {
            const old = parts.find((item) => Number(item.item_id) === part.itemId);
            stored.parts.push({
                id: old?.id ?? Math.max(
                        0,
                        ...baseData.maintenance_plan_parts.map((row) => Number(row.id) || 0),
                        ...stored.parts.map((row) => Number(row.id) || 0)
                    ) + 1,
                plan_id: id,
                item_id: part.itemId,
                quantity_expected: part.quantity
            });
        }
        return {
            ...plan,
            assignments: stored.assignments.filter((row) => Number(row.plan_id) === id)
        };
    });
}
