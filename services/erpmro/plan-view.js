import { getMachineGroupFromCode } from './machine-group.js';
import { isMaintenanceEligible } from './machine-store.js';
import { getAssignedPlans } from './data-source.js';
import { dueDateFor, firstOccurrenceIndexOnOrAfter } from './plan-schedule.js';

const dayMs = 86400000;
const PM_STATUS = Object.freeze({
    not_due: Object.freeze({ label: 'Chưa tới hạn', icon: '◷' }),
    completed: Object.freeze({ label: 'Đã làm', icon: '✓' }),
    not_done: Object.freeze({ label: 'Chưa làm', icon: '!' })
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
    if (order && completedOrderIds.has(String(order.id)))
        return { code: 'completed', ...PM_STATUS.completed };
    return dueDate > today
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
        resultLabel:
            step.result === 'pass'
                ? PM_STATUS.completed.label
                : PM_STATUS.not_done.label,
        isMeasurement: step.response_type === 'measurement'
    }));
    const photos = (order?.photo_files || []).map((filename, index) => ({
        filename,
        url: `/maintenance/machines/${occurrence.machineId}/work-orders/${order.id}/photos/${index}`
    }));
    const isFinished = occurrence.isComplete;
    return {
        ...occurrence,
        checklistId: `mro-pm-checklist-${occurrence.planAssignmentId}-${occurrence.date}`,
        checklistTemplateId: `mro-overview-checklist-${occurrence.planAssignmentId}-${occurrence.date}`,
        orderId: order?.id || null,
        isFinished,
        canAct: occurrence.date <= today && !isFinished,
        steps: viewSteps,
        photos
    };
}

export function buildOccurrences(data, plans, machinesById, from, to, today) {
    const workOrders = new Map(
        data.maintenance_work_orders
            .filter((order) => order.plan_id != null && order.status !== 'cancelled')
            .map((order) => [`${order.plan_id}|${order.machine_id}|${order.scheduled_for}`, order])
    );
    const events = [];
    const completionByOrderId = new Map();
    for (const step of data.maintenance_work_order_steps || []) {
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
            .filter(([, state]) => state.requiredCount > 0 && state.requiredCount === state.passedCount)
            .map(([id]) => id)
    );
    for (const plan of plans) {
        const machine = machinesById.get(plan.machine_id);
        for (let n = firstOccurrenceIndexOnOrAfter(plan, from); ; n += 1) {
            const date = dueDateFor(plan, n);
            if (!date || date > to) break;
            if (date < from) continue;
            const order = workOrders.get(`${plan.id}|${machine.id}|${date}`);
            const dueDate = date;
            const status = eventStatus(order, dueDate, today, completedOrderIds);
            events.push({
                id: `${plan.id}-${machine.id}-${date}`,
                date,
                dueDate,
                planId: plan.id,
                planAssignmentId: plan.assignment_id,
                planCode: plan.code,
                title: plan.name || order?.title,
                machineId: machine.id,
                machineCode: machine.code,
                siteCode: machine.siteCode,
                frequency: frequencyLabel(plan),
                frequencyUnit: plan.frequency_unit,
                statusCode: status.code,
                statusLabel: status.label,
                statusIcon: status.icon,
                workOrderId: order?.id || null,
                href: `/maintenance/machines/${machine.id}?pmMonth=${date.slice(0, 7)}#plans`,
                isComplete: status.code === 'completed',
                isFinished: status.code === 'completed',
                canAct: dueDate <= today && status.code !== 'completed'
            });
        }
    }
    return events.sort(
        (a, b) => a.date.localeCompare(b.date) || a.machineCode.localeCompare(b.machineCode)
    );
}

function machineCalendarWeeks(month, occurrences) {
    const first = utcDate(`${month}-01`);
    const offset = (first.getUTCDay() + 6) % 7;
    const start = addDays(`${month}-01`, -offset);
    const daysInMonth = new Date(
        Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)
    ).getUTCDate();
    const visibleDays = Math.ceil((offset + daysInMonth) / 7) * 7;
    const byDate = new Map();
    for (const occurrence of occurrences)
        byDate.set(occurrence.date, [...(byDate.get(occurrence.date) || []), occurrence]);
    const days = Array.from({ length: visibleDays }, (_, index) => {
        const date = addDays(start, index);
        const events = byDate.get(date) || [];
        const hasAttention = events.some((event) => event.statusCode === 'not_done');
        const allDone = events.length > 0 && events.every((event) => event.isFinished);
        return {
            day: Number(date.slice(8)),
            inMonth: date.startsWith(month),
            events,
            calendarMarkIcon: allDone ? '✓' : hasAttention ? '!' : '◷',
            calendarMarkLabel: allDone
                ? 'Tất cả lượt PM trong ngày đã làm'
                : hasAttention
                  ? 'Có lượt PM trong ngày chưa làm'
                  : 'Các lượt PM trong ngày chưa tới hạn'
        };
    });
    return Array.from({ length: visibleDays / 7 }, (_, index) =>
        days.slice(index * 7, index * 7 + 7)
    );
}

export function buildMachinePlanView(data, machine, requestedMonth) {
    const today = data.meta.asOfLocalDate;
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(requestedMonth || '')
        ? requestedMonth
        : today.slice(0, 7);
    const from = `${month}-01`;
    const to = addDays(`${addMonths(month, 1)}-01`, -1);
    const machinesById = new Map([[machine.id, machine]]);
    const plans = getAssignedPlans(data, machine.id).filter((plan) => plan.status === 'approved');
    const occurrences = buildOccurrences(data, plans, machinesById, from, to, today);
    const indexes = indexChecklist(data);
    const statusLabels = PM_STATUS;
    const groups = plans.map((plan) => {
        const planOccurrences = occurrences
            .filter((occurrence) => occurrence.planAssignmentId === plan.assignment_id)
            .map((occurrence) => buildChecklistOccurrence(occurrence, today, indexes));
        const statusCounts = new Map();
        for (const occurrence of planOccurrences) {
            const status = statusLabels[occurrence.statusCode] || {
                label: occurrence.statusLabel,
                icon: occurrence.statusIcon
            };
            const current = statusCounts.get(occurrence.statusCode) || {
                code: occurrence.statusCode,
                label: status.label,
                icon: status.icon,
                count: 0
            };
            current.count += 1;
            statusCounts.set(occurrence.statusCode, current);
        }
        const next =
            planOccurrences.find((occurrence) => occurrence.date >= today) || planOccurrences[0];
        return {
            ...plan,
            planId: plan.id,
            groupId: `mro-pm-${plan.assignment_id}`,
            title: plan.name,
            planCode: plan.code,
            frequency: frequencyLabel(plan),
            frequencyUnit: plan.frequency_unit,
            nextDueLabel: next?.dueDate || '—',
            occurrenceCount: planOccurrences.length,
            statusSummary: [...statusCounts.values()].slice(0, 3),
            moreStatusCount: Math.max(0, statusCounts.size - 3),
            occurrences: planOccurrences,
            calendarWeeks: machineCalendarWeeks(month, planOccurrences)
        };
    });
    return {
        machinePlans: groups,
        pmMonth: month,
        pmMonthLabel: monthLabel(month),
        pmAsOfDate: today
    };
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
            href: `/maintenance/plan?${query}&view=calendar&month=${date.slice(0, 7)}&date=${date}`
        };
    });
}

export function buildPlanDashboard(data, filters = {}) {
    const today = data.meta.asOfLocalDate;
    const site = data.assets_sites.find((item) => item.code === filters.site);
    const siteCode = site?.code || 'all';
    const siteMachines = data.assets_machines.filter(
        (machine) => !site || machine.site_id === site.id
    );
    const assetId = siteMachines.some((machine) => String(machine.id) === String(filters.asset))
        ? String(filters.asset)
        : 'all';
    const machines = siteMachines
        .filter((machine) => assetId === 'all' || String(machine.id) === assetId)
        .map((machine) => ({
            ...machine,
            siteCode: data.assets_sites.find((item) => item.id === machine.site_id)?.code
        }));
    const machinesById = new Map(machines.map((machine) => [machine.id, machine]));
    const plans = getAssignedPlans(data).filter(
        (plan) => plan.status === 'approved' && machinesById.has(plan.machine_id)
    );
    const timePlans = plans.filter((plan) =>
        ['day', 'week', 'month', 'year'].includes(plan.frequency_unit)
    );
    const view = filters.view === 'calendar' ? 'calendar' : 'list';
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(filters.month || '')
        ? filters.month
        : today.slice(0, 7);
    const historyStart = addMonths(today, -11);
    const historyEnd = addDays(`${addMonths(today, 1)}-01`, -1);
    const monthEnd = addDays(`${addMonths(month, 1)}-01`, -1);
    const allEvents = buildOccurrences(data, timePlans, machinesById, monthStart(historyStart), historyEnd, today);
    const monthEvents = month >= historyStart && month <= today.slice(0, 7)
        ? allEvents.filter((event) => event.date.startsWith(month))
        : buildOccurrences(data, timePlans, machinesById, monthStart(month), monthEnd, today);
    const selectedDate =
        /^\d{4}-\d{2}-\d{2}$/.test(filters.date || '') && filters.date.startsWith(month)
            ? filters.date
            : today.startsWith(month)
              ? today
              : `${month}-01`;
    const actionableSelectedEvents =
        view === 'calendar'
            ? monthEvents.filter((event) => event.date === selectedDate && event.canAct)
            : [];
    const checklistIndexes = actionableSelectedEvents.length ? indexChecklist(data) : null;
    const checklistEvents = new Map(
        actionableSelectedEvents.map((event) => [
            event.id,
            buildChecklistOccurrence(event, today, checklistIndexes)
        ])
    );
    const schedule = view === 'calendar' ? [] : monthEvents;
    const selectedDayEvents = monthEvents
        .filter((event) => event.date === selectedDate)
        .map((event) => checklistEvents.get(event.id) || event);
    const query = `site=${encodeURIComponent(siteCode)}&asset=${encodeURIComponent(assetId)}`;
    const sort = ['title', 'date', 'machine', 'frequency', 'status'].includes(filters.sort)
        ? filters.sort
        : 'date';
    const direction = filters.dir === 'desc' ? 'desc' : 'asc';
    const navigationQuery = `${query}&sort=${sort}&dir=${direction}`;
    const viewQuery = `${navigationQuery}&date=${selectedDate}`;
    const monthly = Array.from({ length: 12 }, (_, index) => {
        const value = addMonths(today, index - 11);
        const rows = allEvents.filter((event) => event.date.startsWith(value));
        const notYetDue = rows.filter((event) => event.statusCode === 'not_due').length;
        const completed = rows.filter((event) => event.statusCode === 'completed').length;
        const notDone = rows.filter((event) => event.statusCode === 'not_done').length;
        return {
            label: monthLabel(value),
            axisLabel: value.slice(5, 7),
            total: rows.length,
            notYetDue,
            completed,
            notDone
        };
    });
    const maxMonthly = Math.max(1, ...monthly.map((item) => item.total));
    const chartHeight = 88;
    for (const item of monthly) {
        const pixelsPerOccurrence = chartHeight / maxMonthly;
        const totalHeight = Math.round(item.total * pixelsPerOccurrence);
        const heights = [
            {
                key: 'notYetDue',
                count: item.notYetDue,
                height: Math.round(item.notYetDue * pixelsPerOccurrence)
            },
            {
                key: 'completed',
                count: item.completed,
                height: Math.round(item.completed * pixelsPerOccurrence)
            },
            {
                key: 'notDone',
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
    const frequencyStatuses = Object.entries(PM_STATUS).map(([code, status]) => ({
        code,
        ...status
    }));
    const types = [
        { unit: 'day', name: 'Theo ngày', tone: 'purple' },
        { unit: 'week', name: 'Hằng tuần', tone: 'orange' },
        { unit: 'month', name: 'Tháng / quý', tone: 'blue' },
        { unit: 'year', name: 'Theo năm', tone: 'teal' }
    ].map((item) => {
        const events = monthEvents.filter(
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
            statusDots: frequencyStatuses
                .filter((status) => statusCount.has(status.code))
                .map((status) => ({ ...status, count: statusCount.get(status.code) }))
        };
    });
    return {
        isCalendar: view === 'calendar',
        hasMachines: machines.length > 0,
        hasHistoryEvents: monthly.some((item) => item.total > 0),
        siteOptions: [
            { code: 'all', name: 'Tất cả nhà máy' },
            ...data.assets_sites.map((item) => ({
                code: item.code,
                name: item.code
            }))
        ].map((item) => ({ ...item, selected: item.code === siteCode })),
        assetOptions: [
            { id: 'all', name: 'Tất cả thiết bị' },
            ...siteMachines.map((machine) => ({
                id: machine.id,
                name: machine.code
            }))
        ].map((item) => ({ ...item, selected: String(item.id) === assetId })),
        listHref: `/maintenance/plan?${viewQuery}&view=list&month=${month}`,
        calendarHref: `/maintenance/plan?${viewQuery}&view=calendar&month=${month}`,
        prevMonthHref: `/maintenance/plan?${navigationQuery}&view=calendar&month=${addMonths(month, -1)}`,
        nextMonthHref: `/maintenance/plan?${navigationQuery}&view=calendar&month=${addMonths(month, 1)}`,
        month,
        monthLabel: monthLabel(month),
        selectedDate,
        query,
        calendarDays: calendarDays(month, selectedDate, monthEvents, navigationQuery),
        selectedDayEvents,
        upcomingCalendarEvents: monthEvents
            .filter((event) => event.date > today)
            .slice(0, 5),
        schedule,
        monthly,
        types,
        counts: {
            monthOccurrences: monthEvents.length
        }
    };
}

export function planFormOptions(data, machine) {
    const machineOptions = data.assets_machines
        .filter(isMaintenanceEligible)
        .map((item) => {
            const siteCode =
                data.assets_sites.find((site) => site.id === item.site_id)?.code || '';
            const group = getMachineGroupFromCode(item.code);
            return {
                id: item.id,
                code: item.code,
                name: item.name,
                siteCode,
                group,
                groupLabel: group || 'Chưa rõ nhóm',
                selected: item.id === machine?.id,
                searchText: `${item.code} ${item.name} ${siteCode} ${group || ''}`.toLocaleLowerCase('vi')
            };
        });
    const machineGroupCounts = new Map();
    for (const option of machineOptions) {
        if (!option.group) continue;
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
    const assigned = getAssignedPlans(data).filter((plan) => plan.status === 'approved');
    const visible = machine && new Set(assigned.filter((p) => p.machine_id === machine.id).map((p) => p.id));
    const drafts = assigned.reduce((byPlan, plan) => {
        if (visible && !visible.has(plan.id)) return byPlan;
        if (!byPlan.has(plan.id)) {
            const part = data.maintenance_plan_parts.find((row) => row.plan_id === plan.id);
            byPlan.set(plan.id, {
                planId: plan.id,
                revision: plan.revision || 1,
                machineIds: [],
                name: plan.name,
                taskType: plan.task_type,
                frequencyUnit: plan.frequency_unit,
                frequencyInterval: plan.frequency_interval,
                firstDueDate: plan.first_due_date,
                checklist: data.maintenance_plan_steps.filter((row) => row.plan_id === plan.id)
                    .sort((a, b) => a.position - b.position).map((row) => row.title).join('\n'),
                partId: part?.item_id || '',
                partQuantity: part?.quantity_expected || ''
            });
        }
        byPlan.get(plan.id).machineIds.push(String(plan.machine_id));
        return byPlan;
    }, new Map());
    return {
        machineOptions, machineGroupOptions, partOptions: data.parts_items,
        planDrafts: JSON.stringify(Object.fromEntries(drafts))
    };
}
