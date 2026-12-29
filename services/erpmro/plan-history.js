import { listFilterOptions, selectFilterValue, searchSuggestions } from './filter-options.js';
import { buildSortHeaders, sortRecords } from './table-sort.js';
import { paginate } from './pagination.js';
import { isValidIsoDate, formatMroDate, formatMroDateKey } from './date-utils.js';
import { getAssignedPlans } from './data-source.js';
import { machineGroup, iterateOccurrences } from './plan-view.js';

const path = '/maintenance/plan/history';
const columns = [
    ['scheduled', 'Ngày kế hoạch'],
    ['checked', 'Ngày checklist'],
    ['site', 'Nhà máy'],
    ['group', 'Nhóm máy'],
    ['machine', 'Mã máy'],
    ['title', 'Công việc'],
    ['performer', 'Người thực hiện'],
    ['status', 'Trạng thái']
].map(([key, label]) => ({ key, label }));

function orderRows(data) {
    const byId = (rows) => new Map(rows.map((row) => [String(row.id), row]));
    const today = data.meta.asOfLocalDate;
    const sites = byId(data.assets_sites);
    const machines = byId(
        data.assets_machines.map((machine) => ({
            ...machine,
            ...machineGroup(machine),
            siteCode: sites.get(String(machine.site_id))?.code
        }))
    );
    const plans = getAssignedPlans(data).filter(
        (plan) =>
            plan.status === 'approved' &&
            ['day', 'week', 'month', 'year'].includes(plan.frequency_unit)
    );
    const orders = byId(data.maintenance_work_orders);
    const steps = new Map();
    for (const step of data.maintenance_work_order_steps) {
        const key = String(step.work_order_id);
        if (!steps.has(key)) steps.set(key, []);
        steps.get(key).push(step);
    }
    const rows = [];
    for (const event of iterateOccurrences(data, plans, machines, '0001-01-01', today, today)) {
        if (!event.isComplete && event.date >= today) continue;
        const key = String(event.workOrderId);
        const order = orders.get(key);
        const items = steps.get(key) || [];
        const checked = event.isComplete
            ? formatMroDateKey(order?.completed_at) ||
              items.reduce((last, step) => {
                  if (step.result !== 'pass') return last;
                  const day = formatMroDateKey(step.performed_at);
                  return day > last ? day : last;
              }, '')
            : '';
        const overdue = !event.isComplete || checked > event.date;
        rows.push({
            id: event.id,
            scheduled: event.date,
            checked,
            site: event.siteCode || '—',
            group: event.groupLabel,
            machine: event.machineCode,
            machineId: event.machineId,
            title: event.title,
            code: event.planCode,
            status: overdue ? 'Quá hạn' : 'Hoàn thành',
            overdue,
            performer: event.performedBy.join(', '),
            photos: [
                ...items
                    .filter((step) => step.photo_filename)
                    .map(
                        (step) =>
                            '/maintenance/work-order-step-photos/' +
                            encodeURIComponent(step.photo_filename)
                    ),
                ...(order?.photo_files || []).map(
                    (_, index) =>
                        `/maintenance/machines/${event.machineId}/work-orders/${order.id}/photos/${index}`
                )
            ]
        });
    }
    return rows;
}

export function planHistory(data, filters) {
    const records = orderRows(data);
    const query = {
        q: String(filters.q || '').trim(),
        date: isValidIsoDate(filters.date || '') ? filters.date : ''
    };
    const options = {};
    let scope = records;
    for (const field of ['site', 'group', 'status']) {
        const choices = listFilterOptions(field === 'group' ? scope : records, field, field);
        query[field] = selectFilterValue(filters[field], choices);
        options[field + 'Options'] = choices.map((item) => ({
            ...item,
            selected: item.id === query[field]
        }));
        if (query[field]) scope = scope.filter((row) => row[field] === query[field]);
    }
    if (query.date) scope = scope.filter((row) => row.scheduled === query.date);
    const values = (row) => [row.machine, row.title, row.code, row.performer];
    const needle = query.q.toLocaleLowerCase('vi');
    const filtered = needle
        ? scope.filter((row) => values(row).join(' ').toLocaleLowerCase('vi').includes(needle))
        : scope;
    const sort = columns.some((col) => col.key === filters.sort) ? filters.sort : 'scheduled';
    const direction = filters.dir === 'asc' ? 'asc' : 'desc';
    const sorted = sortRecords(filtered, {
        key: sort,
        direction,
        valueFor: (row, key) => row[key],
        compareTieBreak: (a, b) => a.id.localeCompare(b.id)
    });
    const page = paginate(sorted, {
        page: filters.page,
        path,
        query: { ...query, sort, dir: direction },
        label: 'lượt PM'
    });
    for (const row of page.rows) {
        row.scheduledLabel = formatMroDate(row.scheduled);
        row.checkedLabel = formatMroDate(row.checked);
    }
    return {
        ...page,
        ...options,
        sort,
        sortDirection: direction,
        search: query.q,
        selectedDate: query.date,
        searchSuggestions: searchSuggestions(scope, values),
        sortHeaders: buildSortHeaders({ columns, sort, direction, path, query }),
        total: filtered.length,
        overdue: filtered.filter((row) => row.overdue).length
    };
}
