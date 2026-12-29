import { getMachineGroupFromCode } from './machine-group.js';
import { isMaintenanceEligible } from './machine-store.js';
import { getAssignedPlans } from './data-source.js';
import { dueDateFor, firstOccurrenceIndexOnOrAfter } from './plan-schedule.js';

const dayMs = 86400000;
const PM_STATUS = Object.freeze({
    not_due: Object.freeze({ label: 'Đã lên lịch', icon: '◷' }),
    in_progress: Object.freeze({ label: 'Đang thực hiện', icon: '↻' }),
    completed: Object.freeze({ label: 'Đã làm', icon: '✓' }),
    not_done: Object.freeze({ label: 'Quá hạn', icon: '!' })
});
const PM_CYCLES = Object.freeze([
    Object.freeze({ unit: 'day', tone: 'day', label: 'Theo ngày' }),
    Object.freeze({ unit: 'week', tone: 'week', label: 'Hằng tuần' }),
    Object.freeze({ unit: 'month', tone: 'month', label: 'Tháng / quý' }),
    Object.freeze({ unit: 'year', tone: 'teal', label: 'Theo năm' })
]);

function utcDate(value) {
    return new Date(`${value}T00:00:00Z`);
}
function isoDate(value) {
    return value.toISOString().slice(0, 10);
}
function addDays(value, days) {
    return isoDate(new Date(utcDate(value).getTime() + days * dayMs));
}
function monthStart(value) {
    return `${value.slice(0, 7)}-01`;
}
function addMonths(value, offset) {
    const date = utcDate(monthStart(value));
    date.setUTCMonth(date.getUTCMonth() + offset);
    return isoDate(date).slice(0, 7);
}
function monthLabel(value) {
    return `${value.slice(5, 7)}/${value.slice(0, 4)}`;
}

function frequencyLabel(plan) {
    const unit = { day: 'ngày', week: 'tuần', month: 'tháng', year: 'năm' }[plan.frequency_unit];
    return unit
        ? Number(plan.frequency_interval) === 1
            ? `Hằng ${unit}`
            : `Mỗi ${plan.frequency_interval} ${unit}`
        : 'Chưa hỗ trợ';
}

function eventStatus(order, dueDate, today, completedOrderIds) {
    if (
        order &&
        (completedOrderIds.has(String(order.id)) ||
            ['completed', 'verified', 'closed'].includes(order.status))
    )
        return { code: 'completed', ...PM_STATUS.completed };
    if (order?.status === 'in_progress') return { code: 'in_progress', ...PM_STATUS.in_progress };
    return dueDate >= today
        ? { code: 'not_due', ...PM_STATUS.not_due }
        : { code: 'not_done', ...PM_STATUS.not_done };
}

function indexChecklist(data) {
    const checklistIndexes = {
        workOrdersById: new Map(
            data.maintenance_work_orders.map((order) => [String(order.id), order])
        ),
        workOrderStepsByOrderId: new Map(),
        planStepsByPlanId: new Map()
    };
    const appendToIndex = (index, key, value) => {
        const normalizedKey = String(key);
        if (!index.has(normalizedKey)) index.set(normalizedKey, []);
        index.get(normalizedKey).push(value);
    };
    {
        for (const step of data.maintenance_work_order_steps) {
            appendToIndex(checklistIndexes.workOrderStepsByOrderId, step.work_order_id, step);
        }
        for (const step of data.maintenance_plan_steps) {
            appendToIndex(checklistIndexes.planStepsByPlanId, step.plan_id, step);
        }
        for (const indexedSteps of [
            checklistIndexes.workOrderStepsByOrderId,
            checklistIndexes.planStepsByPlanId
        ]) {
            for (const steps of indexedSteps.values())
                steps.sort((left, right) => left.position - right.position);
        }
    }
    return checklistIndexes;
}

function buildChecklistOccurrence(occurrence, today, indexes) {
    const order = occurrence.workOrderId
        ? indexes.workOrdersById.get(String(occurrence.workOrderId))
        : null;
    const steps = order
        ? indexes.workOrderStepsByOrderId.get(String(order.id)) || []
        : indexes.planStepsByPlanId.get(String(occurrence.planId)) || [];
    const viewSteps = steps.map((step) => ({
        ...step,
        isPass: step.result === 'pass',
        isFail: step.result === 'fail',
        resultLabel: step.result === 'pass' ? PM_STATUS.completed.label : 'Chưa làm',
        isMeasurement: step.response_type === 'measurement',
        photoUrl:
            order && step.photo_filename
                ? `/maintenance/work-order-step-photos/${step.photo_filename}`
                : null
    }));
    const photos = (order?.photo_files || []).map((filename, index) => ({
        filename,
        url: `/maintenance/machines/${occurrence.machineId}/work-orders/${order.id}/photos/${index}`
    }));
    const isFinished = occurrence.isComplete;
    return {
        ...occurrence,
        checklistId: `mro-pm-checklist-${occurrence.planAssignmentId}-${occurrence.date}`,
        overdue: occurrence.date < today,
        checklistTemplateId: `mro-overview-checklist-${occurrence.planAssignmentId}-${occurrence.date}`,
        orderId: order?.id || null,
        isFinished,
        canAct: occurrence.date <= today && !isFinished,
        steps: viewSteps,
        performedBy: [
            ...new Set(
                viewSteps.map((step) => step.performed_by_name || step.performed_by).filter(Boolean)
            )
        ],
        photos
    };
}

export function* iterateOccurrences(data, plans, machinesById, from, to, today) {
    const teamsById = new Map((data.assets_teams || []).map((team) => [String(team.id), team]));
    const workOrders = (data.maintenance_work_orders || []).filter(
        (order) => order.plan_id != null && order.scheduled_for >= from && order.scheduled_for <= to
    );
    const ordersByAssignmentAndDate = new Map();
    const ordersByPlanMachineAndDate = new Map();
    for (const order of workOrders) {
        if (order.plan_assignment_id != null)
            ordersByAssignmentAndDate.set(
                `${order.plan_assignment_id}|${order.scheduled_for}`,
                order
            );
        else
            ordersByPlanMachineAndDate.set(
                `${order.plan_id}|${order.machine_id}|${order.scheduled_for}`,
                order
            );
    }
    const completionByOrderId = new Map();
    const performedByOrderId = new Map();
    for (const step of data.maintenance_work_order_steps || []) {
        const performer = step.performed_by_name || step.performed_by;
        if (performer) {
            const performers = performedByOrderId.get(String(step.work_order_id)) || new Set();
            performers.add(performer);
            performedByOrderId.set(String(step.work_order_id), performers);
        }
        if (!step.is_required) continue;
        const state = completionByOrderId.get(String(step.work_order_id)) || {
            requiredCount: 0,
            passedCount: 0
        };
        state.requiredCount += 1;
        if (step.result === 'pass') state.passedCount += 1;
        completionByOrderId.set(String(step.work_order_id), state);
    }
    const completedOrderIds = new Set(
        [...completionByOrderId]
            .filter(
                ([, state]) => state.requiredCount > 0 && state.requiredCount === state.passedCount
            )
            .map(([id]) => id)
    );
    const representedOrderIds = new Set();
    for (const plan of plans) {
        const machine =
            machinesById.get(plan.machine_id) || machinesById.get(String(plan.machine_id));
        if (!machine) continue;
        for (let n = firstOccurrenceIndexOnOrAfter(plan, from); ; n += 1) {
            const date = dueDateFor(plan, n);
            if (!date || date > to) break;
            if (date < from) continue;
            const order =
                plan.assignment_id == null
                    ? ordersByPlanMachineAndDate.get(`${plan.id}|${machine.id}|${date}`)
                    : ordersByAssignmentAndDate.get(`${plan.assignment_id}|${date}`) ||
                      ordersByPlanMachineAndDate.get(`${plan.id}|${machine.id}|${date}`);
            if (order?.status === 'cancelled') continue;
            if (order) representedOrderIds.add(String(order.id));
            const teamId = order?.team_id ?? plan.team_id;
            const team = teamId == null ? null : teamsById.get(String(teamId));
            const status = eventStatus(order, date, today, completedOrderIds);
            yield {
                id: `${plan.id}-${machine.id}-${date}`,
                date,
                dueDate: date,
                planId: plan.id,
                planCode: plan.code,
                planAssignmentId: plan.assignment_id,
                title: plan.name || order?.title,
                machineId: machine.id,
                machineCode: machine.code,
                groupKey: machine.groupKey,
                groupLabel: machine.groupLabel,
                responsibleTeam: team?.name || team?.code || null,
                performedBy: [...(performedByOrderId.get(String(order?.id)) || [])],
                siteCode: machine.siteCode,
                frequency: frequencyLabel(plan),
                frequencyUnit: plan.frequency_unit,
                statusCode: status.code,
                statusLabel: status.label,
                statusIcon: status.icon,
                annualStatusCode: annualStatusCode(status.code),
                workOrderId: order?.id || null,
                href: `/maintenance/machines/${machine.id}`,
                isComplete: status.code === 'completed',
                isFinished: status.code === 'completed',
                canAct: date <= today && status.code !== 'completed'
            };
        }
    }
    const plansById = new Map(
        (data.maintenance_plans || []).map((plan) => [String(plan.id), plan])
    );
    for (const order of workOrders) {
        if (representedOrderIds.has(String(order.id)) || order.status === 'cancelled') continue;
        const machine =
            machinesById.get(order.machine_id) || machinesById.get(String(order.machine_id));
        if (!machine) continue;
        const plan = plansById.get(String(order.plan_id));
        const status = eventStatus(order, order.scheduled_for, today, completedOrderIds);
        const teamId = order.team_id ?? plan?.team_id;
        const team = teamId == null ? null : teamsById.get(String(teamId));
        yield {
            id: `order-${order.id}`,
            date: order.scheduled_for,
            dueDate: order.scheduled_for,
            planId: order.plan_id,
            planCode: plan?.code,
            planAssignmentId: order.plan_assignment_id,
            title: order.title || plan?.name || 'Công việc PM',
            machineId: machine.id,
            machineCode: machine.code,
            groupKey: machine.groupKey || machineGroup(machine).groupKey,
            groupLabel: machine.groupLabel || machineGroup(machine).groupLabel,
            responsibleTeam: team?.name || team?.code || null,
            performedBy: [...(performedByOrderId.get(String(order.id)) || [])],
            siteCode: machine.siteCode,
            frequency: plan ? frequencyLabel(plan) : 'Lịch sử PM',
            frequencyUnit: plan?.frequency_unit || null,
            statusCode: status.code,
            statusLabel: status.label,
            statusIcon: status.icon,
            annualStatusCode: annualStatusCode(status.code),
            workOrderId: order.id,
            href: `/maintenance/machines/${machine.id}`,
            isComplete: status.code === 'completed',
            isFinished: status.code === 'completed',
            canAct: order.scheduled_for <= today && status.code !== 'completed'
        };
    }
}

function annualStatusCode(code) {
    if (code === 'completed') return 'completed';
    if (code === 'in_progress') return 'in_progress';
    return code === 'not_due' ? 'planned' : 'overdue';
}

function compareOccurrences(a, b) {
    return a.date.localeCompare(b.date) || a.machineCode.localeCompare(b.machineCode);
}

export function buildOccurrences(data, plans, machinesById, from, to, today) {
    return [...iterateOccurrences(data, plans, machinesById, from, to, today)].sort(
        compareOccurrences
    );
}

function calendarDays(month, selectedDate, events, query) {
    const first = utcDate(`${month}-01`);
    const offset = (first.getUTCDay() + 6) % 7;
    const start = addDays(`${month}-01`, -offset);
    const daysInMonth = new Date(
        Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)
    ).getUTCDate();
    const visibleDays = Math.ceil((offset + daysInMonth) / 7) * 7;
    const byDate = new Map();
    for (const event of events) byDate.set(event.date, [...(byDate.get(event.date) || []), event]);
    return Array.from({ length: visibleDays }, (_, index) => {
        const date = addDays(start, index);
        const matches = byDate.get(date) || [];
        const cycleDots = PM_CYCLES.filter((cycle) =>
            matches.some((event) => event.frequencyUnit === cycle.unit)
        );
        const statusMarks = Object.entries(PM_STATUS)
            .map(([code, status]) => ({
                code,
                ...status,
                count: matches.filter((event) => event.statusCode === code).length
            }))
            .filter((status) => status.count > 0);
        return {
            date,
            day: Number(date.slice(8)),
            inMonth: date.startsWith(month),
            selected: date === selectedDate,
            count: matches.length,
            cycleDots,
            cycleText: cycleDots.map((cycle) => cycle.label).join(', '),
            statusMarks,
            statusText: statusMarks.map((status) => `${status.label}: ${status.count}`).join(', '),
            href: `/maintenance/plan/checklist?${query}&month=${date.slice(0, 7)}&date=${date}`
        };
    });
}

const annualStatuses = [
    { code: 'planned', calendar: true, label: 'Đã lên lịch' },
    { code: 'in_progress', symbol: '↻', label: 'Đang thực hiện' },
    { code: 'completed', symbol: '✓', label: 'Hoàn thành' },
    { code: 'overdue', symbol: '!', label: 'Quá hạn' }
];

export function machineGroup(machine) {
    const group = getMachineGroupFromCode(machine.code);
    return {
        groupKey: group || 'unassigned',
        groupLabel: group || 'Chưa rõ nhóm'
    };
}

function isoWeekStart(year) {
    const januaryFourth = `${year}-01-04`;
    const mondayOffset = (utcDate(januaryFourth).getUTCDay() + 6) % 7;
    return addDays(januaryFourth, -mondayOffset);
}

function isoWeekForDate(value) {
    const date = utcDate(value);
    const mondayDay = (date.getUTCDay() + 6) % 7;
    const thursday = utcDate(addDays(value, 3 - mondayDay));
    const year = thursday.getUTCFullYear();
    const monday = addDays(value, -mondayDay);
    const week =
        Math.round(
            (utcDate(monday).getTime() - utcDate(isoWeekStart(year)).getTime()) / (7 * dayMs)
        ) + 1;
    return { year, week };
}

function buildAnnualPlanning(
    year,
    groups,
    plans,
    machinesById,
    events,
    filters,
    siteCode,
    groupKey,
    today,
    data
) {
    const firstWeek = isoWeekStart(year);
    const nextYearFirstWeek = isoWeekStart(year + 1);
    const weekCount = Math.round(
        (utcDate(nextYearFirstWeek).getTime() - utcDate(firstWeek).getTime()) / (7 * dayMs)
    );
    const weeks = Array.from({ length: weekCount }, (_, index) => {
        const start = addDays(firstWeek, index * 7);
        const thursday = addDays(start, 3);
        return {
            number: index + 1,
            label: `W${String(index + 1).padStart(2, '0')}`,
            monthKey: thursday.slice(0, 7),
            start,
            end: addDays(start, 6)
        };
    });
    const currentIsoWeek = isoWeekForDate(today);
    for (const week of weeks)
        week.isCurrent = currentIsoWeek.year === year && currentIsoWeek.week === week.number;

    const monthHeaders = [];
    for (const week of weeks) {
        const current = monthHeaders[monthHeaders.length - 1];
        if (current?.monthKey === week.monthKey) current.colspan += 1;
        else
            monthHeaders.push({
                monthKey: week.monthKey,
                label: `Tháng ${Number(week.monthKey.slice(5, 7))}`,
                colspan: 1
            });
    }

    const tasksByGroup = new Map();
    for (const plan of plans) {
        const machine = machinesById.get(String(plan.machine_id));
        if (!machine) continue;
        const groupTasks = tasksByGroup.get(machine.groupKey) || new Map();
        const key = String(plan.id);
        const task = groupTasks.get(key) || {
            planId: plan.id,
            title: plan.name,
            frequency: frequencyLabel(plan),
            frequencyUnit: plan.frequency_unit,
            machineIds: new Set()
        };
        task.machineIds.add(String(machine.id));
        groupTasks.set(key, task);
        tasksByGroup.set(machine.groupKey, groupTasks);
    }
    const stepsByPlanId = new Map();
    for (const step of data.maintenance_plan_steps || []) {
        const key = String(step.plan_id);
        const steps = stepsByPlanId.get(key) || [];
        steps.push(step);
        stepsByPlanId.set(key, steps);
    }
    const partsByPlanId = new Map();
    for (const part of data.maintenance_plan_parts || []) {
        const key = String(part.plan_id);
        const rows = partsByPlanId.get(key) || [];
        rows.push(part);
        partsByPlanId.set(key, rows);
    }
    const partsById = new Map((data.parts_items || []).map((part) => [String(part.id), part]));
    const taskRowsByGroup = new Map(
        [...tasksByGroup].map(([key, tasks]) => [
            key,
            [...tasks.values()]
                .map(({ machineIds, ...task }) => {
                    const machines = [...machineIds]
                        .map((id) => machinesById.get(String(id)))
                        .filter(Boolean);
                    const checklist = (stepsByPlanId.get(String(task.planId)) || [])
                        .sort((left, right) => left.position - right.position)
                        .map((step) => step.title);
                    const planParts = partsByPlanId.get(String(task.planId)) || [];
                    const machineCodes = machines.map((machine) => machine.code).join(', ');
                    const partLabel = planParts
                        .map((planPart) => {
                            const part = partsById.get(String(planPart.item_id));
                            return part
                                ? `${part.name}${planPart.quantity_expected ? ` · ${planPart.quantity_expected}` : ''}${part.unit ? ` ${part.unit}` : ''}`
                                : '';
                        })
                        .filter(Boolean)
                        .join(', ');
                    return {
                        ...task,
                        machineCount: machineIds.size,
                        machineCodes,
                        checklist,
                        checklistText: checklist.join('\n'),
                        partLabel,
                        hoverDetails: [
                            task.title,
                            task.frequency,
                            machineCodes,
                            partLabel,
                            ...checklist.map((step) => `• ${step}`)
                        ]
                            .filter(Boolean)
                            .join('\n')
                    };
                })
                .sort(
                    (left, right) =>
                        String(left.title || '').localeCompare(String(right.title || ''), 'vi', {
                            numeric: true,
                            sensitivity: 'base'
                        }) ||
                        String(left.planId).localeCompare(String(right.planId), 'vi', {
                            numeric: true
                        })
                )
        ])
    );

    // The checkbox follows a hidden fallback so an unchecked form submits 0.
    const hasPlans = Array.isArray(filters.hasPlans) ? filters.hasPlans.at(-1) : filters.hasPlans;
    const onlyGroupsWithPlans = hasPlans !== '0';
    const selectedGroupKey = String(filters.cellGroup || '');
    const selectedWeekNumber = Number(filters.week);
    const selectedPlanId = filters.cellPlanId == null ? '' : String(filters.cellPlanId);
    const groupWeekCounts = new Map();
    const taskWeekCounts = new Map();
    const selectedEvents = [];
    for (const event of events) {
        const iso = isoWeekForDate(event.date);
        if (iso.year !== year) continue;
        const groupWeekKey = `${event.groupKey}|${iso.week}`;
        const taskWeekKey = `${groupWeekKey}|${event.planId}`;
        for (const [target, key] of [
            [groupWeekCounts, groupWeekKey],
            [taskWeekCounts, taskWeekKey]
        ]) {
            const aggregate = target.get(key) || { count: 0, statuses: new Map() };
            aggregate.count += 1;
            const status = event.annualStatusCode;
            aggregate.statuses.set(status, (aggregate.statuses.get(status) || 0) + 1);
            target.set(key, aggregate);
        }
        if (
            event.groupKey === selectedGroupKey &&
            iso.week === selectedWeekNumber &&
            (!selectedPlanId || String(event.planId) === selectedPlanId)
        )
            selectedEvents.push(event);
    }
    selectedEvents.sort(
        (left, right) =>
            left.date.localeCompare(right.date) || left.machineCode.localeCompare(right.machineCode)
    );

    const makeCell = (group, week, planId = null) => {
        const key = `${group.groupKey}|${week.number}`;
        const aggregate =
            planId == null ? groupWeekCounts.get(key) : taskWeekCounts.get(`${key}|${planId}`);
        const statusCounts = annualStatuses
            .map((status) => ({
                ...status,
                count: aggregate?.statuses.get(status.code) || 0
            }))
            .filter((status) => status.count > 0);
        const primaryStatus = ['overdue', 'in_progress', 'completed', 'planned']
            .map((code) => statusCounts.find((status) => status.code === code))
            .find(Boolean);
        const count = aggregate?.count || 0;
        const statusSummary = statusCounts.map((status) => status.label).join(', ');
        const selected =
            selectedGroupKey === group.groupKey &&
            selectedWeekNumber === week.number &&
            String(planId ?? '') === selectedPlanId;
        const planQuery = planId == null ? '' : `&cellPlanId=${encodeURIComponent(planId)}`;
        const plansQuery = onlyGroupsWithPlans ? '' : '&hasPlans=0';
        return {
            ...week,
            count,
            statusCounts,
            primaryStatus,
            statusSummary,
            selected,
            href: count
                ? `/maintenance/plan/annual?site=${encodeURIComponent(siteCode)}&group=${encodeURIComponent(groupKey)}&year=${year}&cellGroup=${encodeURIComponent(group.groupKey)}&week=${week.number}${planQuery}${plansQuery}`
                : null
        };
    };

    const visibleGroups = groups
        .filter((group) => groupKey === 'all' || group.groupKey === groupKey)
        .map((group) => ({
            ...group,
            tasks: taskRowsByGroup.get(group.groupKey) || []
        }))
        .filter((group) => !onlyGroupsWithPlans || group.tasks.length > 0);
    const rows = visibleGroups.map((group) => ({
        ...group,
        cells: weeks.map((week) => makeCell(group, week)),
        tasks: group.tasks.map((task) => ({
            ...task,
            cells: weeks.map((week) => makeCell(group, week, task.planId))
        }))
    }));

    const selectedWeek = weeks.find((week) => week.number === selectedWeekNumber);
    const selectedRow = rows.find((row) => row.groupKey === selectedGroupKey);
    const selectedTask = selectedRow?.tasks.find((task) => String(task.planId) === selectedPlanId);
    const selectedCellEvents = selectedRow && selectedWeek ? selectedEvents : [];

    return {
        annualYear: year,
        annualStatuses,
        annualLegendStatuses: annualStatuses.filter((status) => status.code !== 'in_progress'),
        annualColumnCount: weekCount + 3,
        annualYearOptions: Array.from({ length: 11 }, (_, index) => ({
            year: year - 5 + index,
            selected: year - 5 + index === year
        })),
        hasPlansOnly: onlyGroupsWithPlans,
        annualWeeks: weeks,
        annualMonthHeaders: monthHeaders,
        annualRows: rows,
        selectedAnnualCell: selectedCellEvents.length
            ? {
                  groupLabel: selectedRow.groupLabel,
                  taskTitle: selectedTask?.title || null,
                  weekLabel: selectedWeek.label,
                  start: selectedWeek.start,
                  end: selectedWeek.end,
                  events: selectedCellEvents
              }
            : null
    };
}

function groupPlanTasks(events, siteCode, today, selectedTask) {
    const tasks = new Map();
    for (const event of events) {
        const { date, groupKey, planId } = event;
        const taskId = 'pm-task-' + groupKey + '-' + planId;
        const key = date + '|' + taskId;
        if (!tasks.has(key)) {
            const params = new URLSearchParams({
                site: siteCode,
                group: groupKey,
                month: date.slice(0, 7),
                date,
                task: String(planId)
            });
            tasks.set(key, {
                date,
                dueDate: date,
                groupKey,
                groupLabel: event.groupLabel,
                planId,
                title: event.title,
                planCode: event.planCode,
                frequency: event.frequency,
                frequencyUnit: event.frequencyUnit,
                machines: new Map(),
                events: [],
                taskId,
                expanded: String(planId) === selectedTask,
                href: '/maintenance/plan/checklist?' + params + '#' + encodeURIComponent(taskId)
            });
        }
        const task = tasks.get(key);
        const id = String(event.machineId);
        // A historical order and its replacement assignment can share a machine and date.
        task.machines.set(id, (task.machines.get(id) ?? true) && event.isComplete);
        task.events.push(event);
    }
    return [...tasks.values()].map(({ machines, ...task }) => {
        const machineCount = machines.size;
        const completedCount = [...machines.values()].filter(Boolean).length;
        let statusCode = 'not_due';
        if (completedCount === machineCount) statusCode = 'completed';
        else if (task.date < today) statusCode = 'not_done';
        else if (completedCount || task.events.some((event) => event.statusCode === 'in_progress'))
            statusCode = 'in_progress';
        return {
            ...task,
            machineCount,
            completedCount,
            pendingCount: machineCount - completedCount,
            multipleMachines: machineCount > 1,
            searchable: machineCount > 10,
            showStatus: statusCode !== 'not_due',
            statusCode,
            statusIcon: PM_STATUS[statusCode].icon,
            statusLabel: PM_STATUS[statusCode].label,
            machineId: machineCount === 1 ? task.events[0].machineId : undefined
        };
    });
}

function monthlySchedule(data, plans, machinesById, month, today) {
    const history = new Map();
    for (let offset = -11; offset <= 0; offset++) {
        const key = addMonths(today, offset);
        history.set(key, {
            label: monthLabel(key),
            axisLabel: key.slice(5),
            total: 0,
            notYetDue: 0,
            completed: 0,
            notDone: 0
        });
    }
    const from = monthStart(addMonths(today, -11));
    const to = addDays(monthStart(addMonths(today, 1)), -1);
    const monthEvents = [];
    // Keep details only for the selected month, counting the other months as we go.
    for (const event of iterateOccurrences(data, plans, machinesById, from, to, today)) {
        const key = event.date.slice(0, 7);
        const bucket = history.get(key);
        bucket.total++;
        if (event.statusCode === 'completed') bucket.completed++;
        else if (event.statusCode === 'not_due') bucket.notYetDue++;
        else bucket.notDone++;
        if (key === month) monthEvents.push(event);
    }
    if (!history.has(month)) {
        const end = addDays(monthStart(addMonths(month, 1)), -1);
        return {
            monthly: chartMonths(history),
            monthEvents: buildOccurrences(data, plans, machinesById, monthStart(month), end, today)
        };
    }
    return { monthly: chartMonths(history), monthEvents: monthEvents.sort(compareOccurrences) };
}

function chartMonths(history) {
    const monthly = [...history.values()];
    const maxMonthly = Math.max(1, ...monthly.map((item) => item.total));
    const chartHeight = 88;
    for (const item of monthly) {
        const pixelsPerOccurrence = chartHeight / maxMonthly;
        const totalHeight = Math.round(item.total * pixelsPerOccurrence);
        const heights = [
            {
                count: item.notYetDue,
                height: Math.round(item.notYetDue * pixelsPerOccurrence)
            },
            {
                count: item.completed,
                height: Math.round(item.completed * pixelsPerOccurrence)
            },
            {
                count: item.notDone,
                height: Math.round(item.notDone * pixelsPerOccurrence)
            }
        ];
        const remainder = totalHeight - heights.reduce((sum, part) => sum + part.height, 0);
        const largestPart = heights.reduce((largest, part) =>
            part.count > largest.count ? part : largest
        );
        largestPart.height = Math.max(0, largestPart.height + remainder);
        item.totalLabelBottom = totalHeight + 2;
        item.notYetDueStyle = `height:${heights[0].height}px`;
        item.completedStyle = `height:${heights[1].height}px`;
        item.notDoneStyle = `height:${heights[2].height}px`;
    }
    return monthly;
}

export function buildPlanDashboard(data, filters = {}) {
    const today = data.meta.asOfLocalDate;
    const site = data.assets_sites.find((item) => item.code === filters.site);
    const siteCode = site?.code || 'all';
    const siteMachines = data.assets_machines
        .filter((machine) => !site || String(machine.site_id) === String(site.id))
        .map((machine) => ({ ...machine, ...machineGroup(machine) }));
    const groupsByKey = new Map();
    for (const machine of siteMachines) {
        if (!groupsByKey.has(machine.groupKey))
            groupsByKey.set(machine.groupKey, {
                groupKey: machine.groupKey,
                groupLabel: machine.groupLabel,
                machineCount: 0
            });
        groupsByKey.get(machine.groupKey).machineCount += 1;
    }
    const groups = [...groupsByKey.values()].sort((left, right) =>
        left.groupLabel.localeCompare(right.groupLabel, 'vi', {
            numeric: true,
            sensitivity: 'base'
        })
    );
    const selectedAsset =
        filters.view !== 'annual' && filters.asset && filters.asset !== 'all'
            ? siteMachines.find((machine) => String(machine.id) === String(filters.asset))
            : null;
    const requestedGroup = selectedAsset?.groupKey || filters.group || 'all';
    const groupKey = groups.some((group) => group.groupKey === requestedGroup)
        ? requestedGroup
        : 'all';
    const machines = siteMachines
        .filter(
            (machine) =>
                (groupKey === 'all' || machine.groupKey === groupKey) &&
                (!selectedAsset || machine.id === selectedAsset.id)
        )
        .map((machine) => ({
            ...machine,
            siteCode: data.assets_sites.find((item) => String(item.id) === String(machine.site_id))
                ?.code
        }));
    const machinesById = new Map(machines.map((machine) => [String(machine.id), machine]));
    const plans = getAssignedPlans(data).filter(
        (plan) => plan.status === 'approved' && machinesById.has(String(plan.machine_id))
    );
    const timePlans = plans.filter((plan) =>
        ['day', 'week', 'month', 'year'].includes(plan.frequency_unit)
    );
    const view = ['calendar', 'annual'].includes(filters.view) ? filters.view : 'list';
    const isCalendar = view === 'calendar';
    const isAnnual = view === 'annual';
    const isList = !isCalendar && !isAnnual;
    const annualYearValue = /^\d{4}$/.test(String(filters.year || ''))
        ? Number(filters.year)
        : Number(today.slice(0, 4));
    const annualYear = Math.min(2100, Math.max(1900, annualYearValue));
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(filters.month || '')
        ? filters.month
        : today.slice(0, 7);
    const { monthly, monthEvents } = isAnnual
        ? { monthly: [], monthEvents: [] }
        : monthlySchedule(data, timePlans, machinesById, month, today);
    const selectedDate =
        /^\d{4}-\d{2}-\d{2}$/.test(filters.date || '') && filters.date.startsWith(month)
            ? filters.date
            : today.startsWith(month)
              ? today
              : `${month}-01`;
    const tasks = groupPlanTasks(monthEvents, siteCode, today, filters.task);
    const selectedDayTasks = isCalendar ? tasks.filter((task) => task.date === selectedDate) : [];
    const selectedDayEvents = selectedDayTasks.flatMap((task) => task.events);
    if (selectedDayEvents.length) {
        const indexes = indexChecklist(data);
        for (const [index, event] of selectedDayEvents.entries()) {
            Object.assign(event, buildChecklistOccurrence(event, today, indexes));
            event.checklistTemplateId = 'pm-checklist-' + index;
            event.showStatus = event.statusCode !== 'not_due';
        }
    }
    const assetId = String(selectedAsset?.id ?? 'all');
    const query = new URLSearchParams({
        site: siteCode,
        ...(selectedAsset ? { asset: assetId } : { group: groupKey })
    }).toString();
    const monthPath = isList ? '/maintenance/plan' : '/maintenance/plan/checklist';
    const upcomingCalendarEvents = tasks.filter((task) => task.date > today).slice(0, 5);
    const types = isAnnual
        ? []
        : [
              { unit: 'day', name: 'Theo ngày', tone: 'purple' },
              { unit: 'week', name: 'Hằng tuần', tone: 'orange' },
              { unit: 'month', name: 'Tháng / quý', tone: 'blue' },
              { unit: 'year', name: 'Theo năm', tone: 'teal' }
          ].map((item) => {
              const events = tasks.filter(
                  (event) => event.frequencyUnit === item.unit && event.statusCode !== 'cancelled'
              );
              const statusCount = new Map();
              for (const event of events) {
                  const status = event.statusCode;
                  statusCount.set(status, (statusCount.get(status) || 0) + 1);
              }
              return {
                  ...item,
                  count: events.length,
                  statusDots: Object.entries(PM_STATUS)
                      .filter(([code]) => statusCount.has(code))
                      .map(([code, status]) => ({ ...status, code, count: statusCount.get(code) }))
              };
          });
    const annualPlanning = isAnnual
        ? buildAnnualPlanning(
              annualYear,
              groups,
              plans,
              machinesById,
              iterateOccurrences(
                  data,
                  timePlans,
                  machinesById,
                  isoWeekStart(annualYear),
                  addDays(isoWeekStart(annualYear + 1), -1),
                  today
              ),
              filters,
              siteCode,
              groupKey,
              today,
              data
          )
        : {};
    if (annualPlanning.selectedAnnualCell) {
        const indexes = indexChecklist(data);
        const cell = annualPlanning.selectedAnnualCell;
        cell.events = cell.events.map((event) => ({
            ...buildChecklistOccurrence(event, today, indexes),
            showStatus: event.statusCode !== 'not_due'
        }));
        cell.tasks = groupPlanTasks(cell.events, siteCode, today);
        const first = cell.tasks.find((task) => task.statusCode !== 'completed') || cell.tasks[0];
        if (first) first.expanded = true;
    }
    const machineGroupOptions = [{ groupKey: 'all', groupLabel: 'Tất cả nhóm máy' }, ...groups].map(
        (item) => ({ ...item, selected: item.groupKey === groupKey })
    );
    return {
        isCalendar,
        isAnnual,
        isList,
        hasChecklistDialog: isCalendar || isAnnual,
        hasMachines: machines.length > 0,
        hasHistoryEvents: !isAnnual && monthly.some((item) => item.total > 0),
        siteOptions: [
            { code: 'all', name: 'Tất cả nhà máy' },
            ...data.assets_sites.map((item) => ({
                code: item.code,
                name: item.code
            }))
        ].map((item) => ({ ...item, selected: item.code === siteCode })),
        machineGroupOptions,
        listHref: `/maintenance/plan?${query}&month=${month}`,
        calendarHref: `/maintenance/plan/checklist?${query}&month=${month}&date=${selectedDate}`,
        annualHref: `/maintenance/plan/annual?${query}&year=${annualYear}${annualPlanning.hasPlansOnly === false ? '&hasPlans=0' : ''}`,
        prevMonthHref: `${monthPath}?${query}&month=${addMonths(month, -1)}`,
        nextMonthHref: `${monthPath}?${query}&month=${addMonths(month, 1)}`,
        month,
        monthLabel: monthLabel(month),
        selectedDate,
        calendarDays: isAnnual ? [] : calendarDays(month, selectedDate, tasks, query),
        selectedDayTasks,
        selectedDayEvents,
        upcomingCalendarEvents,
        assetId,
        schedule: isList ? tasks : [],
        occurrenceCount: monthEvents.length,
        monthly,
        types,
        ...annualPlanning
    };
}

export function planFormOptions(
    data,
    {
        siteCode = 'all',
        groupKey = 'all',
        returnUrl = '',
        openOnLoad = false,
        includeDrafts = true
    } = {}
) {
    const scopedSiteCode = String(siteCode || 'all').toUpperCase();
    const scopedGroupKey = String(groupKey || 'all').toUpperCase();
    const machineOptions = data.assets_machines.filter(isMaintenanceEligible).map((item) => {
        const itemSiteCode =
            data.assets_sites.find((site) => String(site.id) === String(item.site_id))?.code || '';
        const group = getMachineGroupFromCode(item.code);
        const selected =
            scopedGroupKey !== 'ALL' &&
            (group || 'unassigned').toUpperCase() === scopedGroupKey &&
            (scopedSiteCode === 'ALL' || itemSiteCode.toUpperCase() === scopedSiteCode);
        return {
            id: item.id,
            code: item.code,
            name: item.name,
            siteCode: itemSiteCode,
            group,
            groupLabel: group || 'Chưa rõ nhóm',
            selected,
            searchText:
                `${item.code} ${item.name} ${itemSiteCode} ${group || ''}`.toLocaleLowerCase('vi')
        };
    });
    const machineGroupCounts = new Map();
    for (const option of machineOptions) {
        if (
            !option.group ||
            (scopedSiteCode !== 'ALL' && option.siteCode.toUpperCase() !== scopedSiteCode)
        )
            continue;
        machineGroupCounts.set(option.group, (machineGroupCounts.get(option.group) || 0) + 1);
    }
    const machineGroupOptions = [...machineGroupCounts]
        .map(([group, count]) => ({ group, count }))
        .sort((left, right) =>
            left.group.localeCompare(right.group, 'vi', {
                numeric: true,
                sensitivity: 'base'
            })
        );
    const assigned = includeDrafts
        ? getAssignedPlans(data).filter((plan) => plan.status === 'approved')
        : [];
    const stepsByPlanId = new Map();
    for (const step of data.maintenance_plan_steps || []) {
        const key = String(step.plan_id);
        const rows = stepsByPlanId.get(key) || [];
        rows.push(step);
        stepsByPlanId.set(key, rows);
    }
    const partsByPlanId = new Map();
    for (const part of data.maintenance_plan_parts || []) {
        const key = String(part.plan_id);
        const rows = partsByPlanId.get(key) || [];
        rows.push(part);
        partsByPlanId.set(key, rows);
    }
    const drafts = assigned.reduce((byPlan, plan) => {
        if (!byPlan.has(plan.id)) {
            const planSteps = stepsByPlanId.get(String(plan.id)) || [];
            byPlan.set(plan.id, {
                planId: plan.id,
                revision: plan.revision || 1,
                machineIds: [],
                name: plan.name,
                taskType: plan.task_type,
                frequencyUnit: plan.frequency_unit,
                frequencyInterval: plan.frequency_interval,
                firstDueDate: plan.first_due_date,
                checklist: [...planSteps]
                    .sort((a, b) => a.position - b.position)
                    .map((row) => row.title)
                    .join('\n'),
                parts: (partsByPlanId.get(String(plan.id)) || []).map((row) => ({
                    itemId: row.item_id,
                    quantity: row.quantity_expected
                }))
            });
        }
        byPlan.get(plan.id).machineIds.push(String(plan.machine_id));
        return byPlan;
    }, new Map());
    return {
        machineOptions,
        planGroupOptions: machineGroupOptions,
        asOfDate: data.meta.asOfLocalDate,
        partOptions: data.parts_items,
        planDrafts: JSON.stringify(Object.fromEntries(drafts)),
        planReturnUrl: returnUrl,
        showPlanForm: true,
        createPlanOnLoad: openOnLoad,
        planScopeSiteCode: scopedSiteCode
    };
}
