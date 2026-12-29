import { createDomainError } from './domain-error.js';
import { checklistNote } from './checklist-note.js';
import { isValidIsoDate } from './date-utils.js';
import { readJsonFile, updateJsonFile } from './json-file-store.js';
import { occurrenceIndexForDate } from './plan-schedule.js';
import { workflowStorageDirectoryUrl } from '../../config/erpmro-storage.config.js';
import { usesPostgresPm } from '../../config/erpmro-pm.config.js';
import { savePmChecklistStep } from '../../models/erpmro/pm.model.js';

const storeUrl = new URL('work-orders.json', workflowStorageDirectoryUrl);
const legacyStoreUrl = new URL('../../var/erpmro/work-orders.json', import.meta.url);
const emptyWorkOrderStore = () => ({ orders: [], steps: [] });

export async function readWorkOrderChanges(fileUrl = storeUrl) {
    const fallback =
        String(fileUrl) === String(storeUrl)
            ? () => readJsonFile(legacyStoreUrl, emptyWorkOrderStore)
            : emptyWorkOrderStore;
    const value = await readJsonFile(fileUrl, fallback);
    return {
        orders: Array.isArray(value.orders) ? value.orders : [],
        steps: Array.isArray(value.steps) ? value.steps : []
    };
}
function isPlanOccurrence(plan, date) {
    if (!plan || !isValidIsoDate(date) || !plan.first_due_date)
        return false;
    const isActive = plan.status === 'approved' && plan.assignment_status === 'approved';
    const isRetiredHistory =
        plan.status === 'retired' &&
        plan.assignment_status === 'retired' &&
        Boolean(plan.retired_at) &&
        date <= plan.retired_at;
    if (!isActive && !isRetiredHistory) return false;
    if (plan.effective_from && date < plan.effective_from) return false;
    return occurrenceIndexForDate(plan, date) !== null;
}

function mutate(action, fileUrl) {
    const fallback =
        String(fileUrl) === String(storeUrl)
            ? () => readJsonFile(legacyStoreUrl, emptyWorkOrderStore)
            : emptyWorkOrderStore;
    return updateJsonFile(fileUrl, fallback, (changes) => {
        changes.orders = Array.isArray(changes.orders) ? changes.orders : [];
        changes.steps = Array.isArray(changes.steps) ? changes.steps : [];
        return action(changes);
    });
}
function ensureOccurrenceChecklist(changes, plan, date, data, actor) {
    const existing = [...changes.orders, ...data.maintenance_work_orders].find(
        (item) =>
            item.plan_id === plan.id &&
            item.machine_id === plan.machine_id &&
            item.scheduled_for === date &&
            item.status !== 'cancelled'
    );
    if (existing)
        return {
            order: existing,
            steps: [...changes.steps, ...data.maintenance_work_order_steps].filter(
                (step) => String(step.work_order_id) === String(existing.id)
            )
        };
    const id =
        Math.max(
            0,
            ...data.maintenance_work_orders.map((item) => Number(item.id)),
            ...changes.orders.map((item) => Number(item.id))
        ) + 1;
    const order = {
        id,
        machine_id: plan.machine_id,
        plan_id: plan.id,
        plan_assignment_id: plan.assignment_id,
        scheduled_for: date,
        status: 'scheduled',
        team_id: plan.team_id,
        title: plan.name,
        created_at: new Date().toISOString(),
        created_by: actor,
        completed_at: null
    };
    changes.orders.push(order);
    let stepId = Math.max(
        0,
        ...data.maintenance_work_order_steps.map((item) => Number(item.id)),
        ...changes.steps.map((item) => Number(item.id))
    );
    const createdSteps = [];
    for (const step of data.maintenance_plan_steps
        .filter((item) => item.plan_id === plan.id)
        .sort((a, b) => a.position - b.position)) {
        const workOrderStep = {
            id: ++stepId,
            work_order_id: id,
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
            performed_at: null
        };
        changes.steps.push(workOrderStep);
        createdSteps.push(workOrderStep);
    }
    return { order, steps: createdSteps };
}

export function saveChecklistStep(params, plan, input, data, actor, fileUrl = storeUrl) {
    if (params.planId) {
        if (!isPlanOccurrence(plan, params.date))
            throw createDomainError('Lượt PM không hợp lệ hoặc quy tắc chưa được duyệt.');
        if (params.date > data.meta.asOfLocalDate)
            throw createDomainError('Chưa đến ngày thực hiện của lượt PM này.');
    }
    if (usesPostgresPm) {
        return savePmChecklistStep({
            params,
            plan,
            input,
            today: data.meta.asOfLocalDate,
            actor
        });
    }
    return mutate((changes) => {
        let order;
        let stepId = params.stepId;
        if (params.planId) {
            const occurrence = ensureOccurrenceChecklist(changes, plan, params.date, data, actor);
            order = occurrence.order;
            const match = occurrence.steps.find(
                (item) => String(item.source_plan_step_id) === stepId
            );
            if (!match) throw createDomainError('Không tìm thấy bước checklist.', 404);
            stepId = match.id;
        } else {
            order = [...changes.orders, ...data.maintenance_work_orders].find(
                (item) =>
                    String(item.id) === params.id && String(item.machine_id) === params.machineId
            );
        }
        if (!order) throw createDomainError('Không tìm thấy lệnh bảo trì.', 404);
        if (!params.planId && order.plan_id != null) {
            const plan = data.maintenance_plans.find(
                (row) => String(row.id) === String(order.plan_id)
            );
            const assignment = data.maintenance_plan_assignments.find(
                (row) =>
                    (order.plan_assignment_id == null ||
                        String(row.id) === String(order.plan_assignment_id)) &&
                    String(row.plan_id) === String(order.plan_id) &&
                    String(row.machine_id) === String(order.machine_id)
            );
            const eligible =
                (plan?.status === 'approved' && assignment?.status === 'approved') ||
                (plan?.status === 'retired' &&
                    assignment?.status === 'retired' &&
                    Boolean(assignment.retired_at) &&
                    order.scheduled_for <= assignment.retired_at);
            if (!eligible)
                throw createDomainError('Lượt PM không hợp lệ hoặc quy tắc chưa được duyệt.');
        }
        if (order.scheduled_for > data.meta.asOfLocalDate)
            throw createDomainError('Chưa đến ngày thực hiện checklist.');
        if (['completed', 'verified', 'closed', 'cancelled'].includes(order.status))
            throw createDomainError('Lệnh đã kết thúc, không thể sửa checklist.');
        const step =
            changes.steps.find((item) => String(item.id) === String(stepId)) ||
            data.maintenance_work_order_steps.find((item) => String(item.id) === String(stepId));
        if (!step || step.work_order_id !== order.id)
            throw createDomainError('Không tìm thấy bước checklist.', 404);
        const result = String(input.result || '');
        if (!['pass', 'fail'].includes(result))
            throw createDomainError('Vui lòng chọn Đạt hoặc Không đạt.');
        const note = checklistNote(input, step, order.scheduled_for, data.meta.asOfLocalDate);
        const performedByName = Object.hasOwn(input, 'performedByName')
            ? String(input.performedByName || '').trim()
            : String(step.performed_by_name || '').trim();
        if (result === 'pass' && !performedByName)
            throw createDomainError('Vui lòng nhập tên nhân viên thực hiện.');
        if (performedByName.length > 100)
            throw createDomainError('Tên nhân viên không được quá 100 ký tự.');
        const measured = String(input.measuredValue || '').trim();
        if (
            result === 'pass' &&
            step.response_type === 'measurement' &&
            (!measured || !Number.isFinite(Number(measured)))
        )
            throw createDomainError('Vui lòng nhập giá trị đo hợp lệ.');
        const updatedStep = {
            ...step,
            result,
            measured_value: measured ? Number(measured) : null,
            note: note || null,
            performed_by_name: performedByName || null,
            performed_by: actor,
            performed_at: new Date().toISOString(),
            photo_filename: input.photoFilename || step.photo_filename || null
        };
        const stepIndex = changes.steps.findIndex((item) => item.id === step.id);
        if (stepIndex < 0) changes.steps.push(updatedStep);
        else changes.steps[stepIndex] = updatedStep;
        const orderStepsById = new Map(
            data.maintenance_work_order_steps
                .filter((item) => item.work_order_id === order.id)
                .map((item) => [String(item.id), item])
        );
        for (const changedStep of changes.steps) {
            if (changedStep.work_order_id === order.id)
                orderStepsById.set(String(changedStep.id), changedStep);
        }
        orderStepsById.set(String(updatedStep.id), updatedStep);
        const orderSteps = [...orderStepsById.values()];
        const requiredSteps = orderSteps.filter((item) => item.is_required);
        const isComplete =
            requiredSteps.length > 0 && requiredSteps.every((item) => item.result === 'pass');
        const hasProgress = orderSteps.some((item) => item.result !== 'pending');
        const now = new Date().toISOString();
        const updatedOrder = {
            ...order,
            status: isComplete ? 'completed' : hasProgress ? 'in_progress' : 'scheduled',
            completed_at: isComplete ? now : null,
            completed_by: isComplete ? actor : null
        };
        const orderIndex = changes.orders.findIndex((item) => item.id === order.id);
        if (orderIndex < 0) changes.orders.push(updatedOrder);
        else changes.orders[orderIndex] = updatedOrder;
        return {
            step: updatedStep,
            order: updatedOrder,
            previousPhotoFilename: step.photo_filename || null
        };
    }, fileUrl);
}
