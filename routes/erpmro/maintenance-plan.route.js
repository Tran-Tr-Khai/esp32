import { buildSortHeaders, sortRecords } from '../../services/erpmro/table-sort.js';
import { planHistory } from '../../services/erpmro/plan-history.js';
import express from 'express';
import { savePlan } from '../../services/erpmro/plan-store.js';
import { buildPlanDashboard, planFormOptions } from '../../services/erpmro/plan-view.js';
import { getMaintenanceWorkflowData } from '../../services/erpmro/workflow-data-source.js';
import { getDatabaseRepairFormData } from '../../services/erpmro/database-data-source.js';
import { sendKnownApiError } from './api-response.js';

const router = express.Router();

const scheduleColumns = [
    { key: 'title', label: 'Công việc / Quy tắc' },
    { key: 'date', label: 'Ngày PM' },
    { key: 'machine', label: 'Nhóm máy' },
    { key: 'frequency', label: 'Chu kỳ' },
    { key: 'status', label: 'Trạng thái' }
];

const allowedSorts = new Set(scheduleColumns.map((column) => column.key));

function scheduleTable(dashboard, filters, today, site, group) {
    const sort = allowedSorts.has(filters.sort) ? filters.sort : 'date';
    const direction = filters.dir === 'desc' ? 'desc' : 'asc';

    const query = {
        asset: dashboard.assetId,
        sort,
        dir: direction,
        site,
        group,
        month: dashboard.month,
        date: dashboard.selectedDate
    };
    const sortedSchedule =
        sort === 'date'
            ? [...dashboard.schedule].sort((left, right) => {
                  const leftIsPast = left.dueDate < today;
                  const rightIsPast = right.dueDate < today;
                  if (leftIsPast !== rightIsPast) return leftIsPast ? 1 : -1;
                  const comparison = left.dueDate.localeCompare(right.dueDate);
                  return direction === 'asc' ? comparison : -comparison;
              })
            : sortRecords(dashboard.schedule, {
                  key: sort,
                  direction,
                  valueFor: (row, key) =>
                      ({
                          title: row.title,
                          date: row.dueDate,
                          machine: row.groupLabel,
                          frequency: row.frequency,
                          status: row.statusLabel
                      })[key],
                  compareTieBreak: (left, right) => left.dueDate.localeCompare(right.dueDate)
              });
    const scheduleWithPastState = sortedSchedule.map((row) => ({
        ...row,
        isPast: row.dueDate < today
    }));
    const sortHeaders = buildSortHeaders({
        columns: scheduleColumns,
        sort,
        direction,
        path: '/maintenance/plan',
        query
    });
    return {
        schedule: scheduleWithPastState,
        sortHeaders,
        currentSort: sort,
        currentDirection: direction
    };
}

router.get('/plan/history', async (req, res, next) => {
    try {
        const data = await getMaintenanceWorkflowData();
        return res.render('erpmro/plan-history', {
            title: 'Lịch sử bảo trì định kỳ',
            layout: 'erpmro',
            erpmroPage: true,
            erpmroHistoryPage: true,
            erpmroPlanHistoryNav: true,
            ...planHistory(data, req.query)
        });
    } catch (error) {
        return next(error);
    }
});

router.get(['/plan', '/plan/checklist', '/plan/annual'], async (req, res, next) => {
    try {
        const routeView =
            req.path === '/plan/annual'
                ? 'annual'
                : req.path === '/plan/checklist'
                  ? 'calendar'
                  : 'list';
        if (req.path === '/plan' && req.query.view) {
            const redirectUrl = new URL(req.originalUrl, 'http://localhost');
            const legacyView = redirectUrl.searchParams.get('view');
            redirectUrl.pathname =
                legacyView === 'annual'
                    ? '/maintenance/plan/annual'
                    : legacyView === 'calendar'
                      ? '/maintenance/plan/checklist'
                      : '/maintenance/plan';
            redirectUrl.searchParams.delete('view');
            return res.redirect(302, `${redirectUrl.pathname}${redirectUrl.search}`);
        }
        const quick = routeView === 'annual' && req.query.quick === '1';
        const needsForm = !quick && (routeView !== 'calendar' || req.query.create === '1');
        const data = await getMaintenanceWorkflowData(
            needsForm ? await getDatabaseRepairFormData() : null
        );
        const dashboard = buildPlanDashboard(data, { ...req.query, view: routeView });
        if (quick)
            return res.render('erpmro/partials/pm-week-checklist', {
                layout: false,
                selectedAnnualCell: dashboard.selectedAnnualCell
            });
        const site = dashboard.siteOptions.find((option) => option.selected).code;
        const group = dashboard.machineGroupOptions.find((option) => option.selected).groupKey;
        const listOptions = dashboard.isList
            ? scheduleTable(dashboard, req.query, data.meta.asOfLocalDate, site, group)
            : {};
        const formOptions =
            needsForm &&
            planFormOptions(data, {
                siteCode: site,
                groupKey: group,
                returnUrl: dashboard.isAnnual
                    ? dashboard.annualHref
                    : dashboard.isCalendar
                      ? dashboard.calendarHref
                      : dashboard.listHref,
                openOnLoad: req.query.create === '1',
                includeDrafts: dashboard.isList
            });
        return res.render('erpmro/plan', {
            title: dashboard.isAnnual
                ? 'Kế hoạch năm'
                : dashboard.isCalendar
                  ? 'Lịch và checklist PM'
                  : 'Kế hoạch bảo trì',
            layout: 'erpmro',
            erpmroPage: true,
            erpmroPlanPage: true,
            erpmroPlanSection: !dashboard.isAnnual,
            erpmroAnnualPlanPage: dashboard.isAnnual,
            formAction: dashboard.isAnnual
                ? '/maintenance/plan/annual'
                : dashboard.isCalendar
                  ? '/maintenance/plan/checklist'
                  : '/maintenance/plan',
            ...dashboard,
            ...listOptions,
            ...formOptions
        });
    } catch (error) {
        return next(error);
    }
});

router.post('/api/pm-plans', async (req, res, next) => {
    try {
        const data = await getMaintenanceWorkflowData(await getDatabaseRepairFormData());
        const plan = await savePlan(req.body || {}, data, req.body?.defaultMachineId);
        const requestedMachineId = String(req.body?.defaultMachineId || '');
        const landingAssignment =
            plan.assignments.find(
                (assignment) => String(assignment.machine_id) === requestedMachineId
            ) || plan.assignments[0];
        return res.status(req.body?.planId ? 200 : 201).json({
            id: plan.id,
            code: plan.code,
            assignmentCount: plan.assignments.length,
            url: `/maintenance/machines/${landingAssignment.machine_id}`
        });
    } catch (error) {
        const response = sendKnownApiError(res, error);
        if (response) return response;
        return next(error);
    }
});

export default router;
