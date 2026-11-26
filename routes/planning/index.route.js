import express from 'express';
import {
    authenticate,
    authorize
} from '../../middlewares/middleware.js';
import * as maintenanceSchedule from '../../models/planning/maintenance-schedule.model.js';
import { dateRangeForPeriod } from '../../models/planning/maintenance-schedule.model.js';
import { todayInVietnam } from '../../utils/postgres.js';
import maintenanceScheduleRoute from './maintenance-schedule.route.js';

const router = express.Router();
router.use(authenticate, authorize(['ADMIN', 'USER1', 'SYSADMIN']));
router.use('/api/maintenance-schedule', maintenanceScheduleRoute);
function isValidDate(value) {
    if (!value) return true;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}


router.get('/', renderMaintenanceSchedule);
async function renderMaintenanceSchedule(req, res, next) {
    const today = todayInVietnam();
    const selectedDate = selectedMaintenanceDate(req, today);
    const period = 'month';
    const { startDate: rangeStart, endDate: rangeEnd } = dateRangeForPeriod(selectedDate, period);
    const filters = {
        teamId: /^\d+$/.test(String(req.query.team || '')) ? Number(req.query.team) : null,
        status: ''
    };
    try {
        const generationStart = dateOffset(today, -30);
        const generationEnd = dateOffset(today, 60);
        await maintenanceSchedule.ensureOccurrencesBetween(generationStart, generationEnd, req.user.id);
        if (rangeStart < generationStart || rangeEnd > generationEnd) {
            await maintenanceSchedule.ensureOccurrencesBetween(rangeStart, rangeEnd, req.user.id);
        }
        const [assets, teams, technicians, plans, occurrences] = await Promise.all([
            maintenanceSchedule.listAssets(),
            maintenanceSchedule.listTeams(),
            maintenanceSchedule.listTechnicians(),
            maintenanceSchedule.listPlans(),
            maintenanceSchedule.listOccurrences(rangeStart, rangeEnd, today, { teamId: filters.teamId })
        ]);
        const dailyView = buildMaintenanceMatrix(selectedDate, today, occurrences, plans, filters.teamId);
        return res.render('planning/maintenance-schedule', {
            title: 'Daily schedule | Maintenance Planning',
            planningPage: true,
            maintenanceSchedulePage: true,
            setupRequired: false,
            selectedDate,
            today,
            filters: { team: filters.teamId || '', status: filters.status },
            monthValue: selectedDate.slice(0, 7),
            assets,
            teams,
            technicians,
            matrixDays: dailyView.days,
            matrixWeeks: dailyView.weeks,
            matrixRows: dailyView.rows,
            planTableRows: dailyView.planTableRows,
            matrixColumnCount: dailyView.columnCount,
            monthTotals: dailyView.monthTotals
        });
    } catch (error) {
        if (error.code === '42P01' || error.code === '3F000') {
            return res.render('planning/maintenance-schedule', {
                title: 'Daily schedule | Maintenance Planning',
                planningPage: true,
                maintenanceSchedulePage: true,
                setupRequired: true,
                selectedDate,
                today,
                filters: { team: filters.teamId || '', status: filters.status },
                assets: [], teams: [], technicians: []
            });
        }
        return next(error);
    }
}

/** Chọn ngày hiển thị từ query string hoặc dùng ngày hiện tại. */
function selectedMaintenanceDate(req, today) {
    const month = String(req.query.month || '');
    const date = String(req.query.date || '');
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
        if (date && isValidDate(date) && date.startsWith(`${month}-`)) return date;
        return today.startsWith(`${month}-`) ? today : `${month}-01`;
    }
    return date && isValidDate(date) ? date : today;
}

/** Tạo các hàng kế hoạch và ô lịch bảo trì cho tháng được chọn. */
function buildMaintenanceMatrix(selectedDate, today, occurrences, plans, teamId = null) {
    const [year, month] = selectedDate.slice(0, 7).split('-').map(Number);
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const mondayOffset = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
    const byPlanAndDate = new Map();
    for (const occurrence of occurrences) {
        const dueDate = String(occurrence.due_date).slice(0, 10);
        byPlanAndDate.set(`${String(occurrence.plan_id)}:${dueDate}`, occurrence);
    }

    const days = Array.from({ length: daysInMonth }, (_item, index) => {
        const dayNumber = index + 1;
        const date = `${selectedDate.slice(0, 7)}-${String(dayNumber).padStart(2, '0')}`;
        const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
        const weekNumber = Math.floor((mondayOffset + index) / 7) + 1;
        return {
            date,
            dayNumber,
            weekday: ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'][weekday],
            isWeekend: weekday === 0 || weekday === 6,
            isSelected: date === selectedDate,
            isToday: date === today,
            weekNumber,
            tone: ((weekNumber - 1) % 4) + 1
        };
    });
    const weeks = [];
    for (const day of days) {
        let week = weeks.find((item) => item.number === day.weekNumber);
        if (!week) {
            week = { number: day.weekNumber, label: `W${day.weekNumber}`, span: 0, tone: day.tone };
            weeks.push(week);
        }
        week.span += 1;
    }

    const plansWithJobs = new Set(occurrences.map((item) => String(item.plan_id)));
    const visiblePlans = plans
        .filter((plan) => plansWithJobs.has(String(plan.id)))
        .sort((a, b) => String(a.team_name).localeCompare(String(b.team_name))
            || String(a.machine_code).localeCompare(String(b.machine_code))
            || String(a.name).localeCompare(String(b.name)));
    const rows = visiblePlans.map((plan) => {
        const cells = days.map((day) => {
            const sourceOccurrence = byPlanAndDate.get(`${String(plan.id)}:${day.date}`) || null;
            const occurrence = sourceOccurrence ? {
                ...sourceOccurrence,
                requiredPendingCount: (sourceOccurrence.steps || []).filter((step) => step.required && step.result === 'pending').length
            } : null;
            const failedCount = Number(occurrence?.failed_step_count || 0);
            const markerState = !occurrence ? ''
                : failedCount ? 'issue'
                    : occurrence.display_status === 'overdue' ? 'overdue'
                        : occurrence.status === 'completed' ? 'complete'
                            : occurrence.status === 'skipped' ? 'skipped'
                                : occurrence.status === 'in_progress' ? 'in-progress' : 'scheduled';
            const marker = occurrence?.display_status === 'overdue' || failedCount ? '!'
                : occurrence?.status === 'completed' ? '✓'
                    : occurrence?.status === 'skipped' ? '–'
                        : occurrence?.status === 'in_progress' ? '◐' : occurrence ? '○' : '';
            return { ...day, occurrence, markerState, marker };
        });
        const jobs = cells.map((cell) => cell.occurrence).filter(Boolean);
        const completedCount = jobs.filter((item) => item.status === 'completed').length;
        const checkedSteps = jobs.reduce((sum, item) => sum + Number(item.completed_step_count || 0), 0);
        const totalSteps = jobs.reduce((sum, item) => sum + Number(item.step_count || 0), 0);
        const progressPercent = jobs.length ? Math.round((completedCount / jobs.length) * 100) : 0;
        return {
            ...plan,
            cells,
            jobCount: jobs.length,
            completedCount,
            checkedSteps,
            totalSteps,
            progressPercent
        };
    });
    const planTableRows = plans
        .filter((plan) => plan.is_active && (!teamId || Number(plan.team_id) === Number(teamId)))
        .map((plan) => {
            const jobs = occurrences.filter((item) => String(item.plan_id) === String(plan.id));
            const completedCount = jobs.filter((item) => item.status === 'completed').length;
            const checkedSteps = jobs.reduce((sum, item) => sum + Number(item.completed_step_count || 0), 0);
            const totalSteps = jobs.reduce((sum, item) => sum + Number(item.step_count || 0), 0);
            return {
                ...plan,
                cadenceLabel: maintenanceCadenceLabel(plan),
                jobCount: jobs.length,
                completedCount,
                checkedSteps,
                totalSteps,
                standardStepCount: Number(plan.step_count || 0),
                progressPercent: totalSteps ? Math.round((checkedSteps / totalSteps) * 100) : 0,
                failedCount: jobs.reduce((sum, item) => sum + Number(item.failed_step_count || 0), 0)
            };
        });
    const completedJobs = occurrences.filter((item) => item.status === 'completed').length;
    const monthTotals = {
        jobCount: occurrences.length,
        completedCount: completedJobs,
        overdueCount: occurrences.filter((item) => item.display_status === 'overdue').length,
        issueCount: occurrences.reduce((sum, item) => sum + Number(item.failed_step_count || 0), 0),
        checkedSteps: occurrences.reduce((sum, item) => sum + Number(item.completed_step_count || 0), 0),
        totalSteps: occurrences.reduce((sum, item) => sum + Number(item.step_count || 0), 0),
        progressPercent: occurrences.length ? Math.round((completedJobs / occurrences.length) * 100) : 0
    };
    return {
        days,
        weeks,
        rows,
        planTableRows,
        columnCount: days.length + 3,
        monthTotals
    };
}

/** Chuyển chu kỳ và khoảng lặp thành nhãn dễ đọc trên giao diện. */
function maintenanceCadenceLabel(plan) {
    const interval = Math.max(1, Number(plan.interval_count) || 1);
    if (plan.frequency === 'daily') return interval === 1 ? 'Daily' : `Every ${interval} days`;
    if (plan.frequency === 'weekly') return interval === 1 ? 'Weekly' : `Every ${interval} weeks`;
    if (plan.frequency === 'monthly') return interval === 1 ? 'Monthly' : `Every ${interval} months`;
    if (plan.frequency === 'quarterly') return interval === 1 ? 'Quarterly' : `Every ${interval * 3} months`;
    if (plan.frequency === 'semiannual') return interval === 1 ? 'Every 6 months' : `Every ${interval * 6} months`;
    if (plan.frequency === 'annual') return interval === 1 ? 'Annually' : `Every ${interval} years`;
    return 'Custom cadence';
}

/** Cộng hoặc trừ ngày trên chuỗi ngày ISO. */
function dateOffset(value, offset) {
    const date = new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
}

/** Dựng bản xem trước Gantt bằng dữ liệu mẫu, không đọc hoặc ghi dự án thật. */

export default router;
