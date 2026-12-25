import express from 'express';
import { savePlan } from '../../services/erpmro/plan-store.js';
import { buildPlanDashboard, planFormOptions } from '../../services/erpmro/plan-view.js';
import { buildSortHeaders, sortRecords } from '../../services/erpmro/table-sort.js';
import { getMaintenanceWorkflowData } from '../../services/erpmro/workflow-data-source.js';
import { getDatabaseRepairFormData } from '../../services/erpmro/database-data-source.js';
import { sendKnownApiError } from './api-response.js';

const router = express.Router();
const scheduleColumns = [
    { key: 'title', label: 'Công việc / Quy tắc' },
    { key: 'date', label: 'Ngày PM' },
    { key: 'machine', label: 'Thiết bị' },
    { key: 'frequency', label: 'Chu kỳ' },
    { key: 'status', label: 'Trạng thái' }
];

router.get('/plan', async (req, res, next) => {
    try {
        const data = await getMaintenanceWorkflowData(
            req.query.view === 'calendar' ? null : await getDatabaseRepairFormData()
        );
        const dashboard = buildPlanDashboard(data, req.query);
        const allowedSorts = new Set(scheduleColumns.map((column) => column.key));
        const sort = allowedSorts.has(req.query.sort) ? req.query.sort : 'date';
        const direction = req.query.dir === 'desc' ? 'desc' : 'asc';
        const today = data.meta.asOfLocalDate;
        const query = {
            site: dashboard.siteOptions.find((option) => option.selected)?.code || 'all',
            asset: dashboard.assetOptions.find((option) => option.selected)?.id || 'all',
            view: dashboard.isCalendar ? 'calendar' : 'list',
            month: dashboard.month,
            date: dashboard.selectedDate,
            sort,
            dir: direction
        };
        const sortedSchedule = dashboard.isCalendar
            ? dashboard.schedule
            : sort === 'date'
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
                              machine: row.machineCode,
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
        return res.render('erpmro/plan', {
            title: 'Kế hoạch PM',
            layout: 'erpmro',
            erpmroPage: true,
            erpmroPlanPage: true,
            ...dashboard,
            ...(!dashboard.isCalendar && planFormOptions(data)),
            schedule: scheduleWithPastState,
            sortHeaders,
            currentSort: sort,
            currentDirection: direction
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
