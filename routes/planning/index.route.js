import express from 'express';
import {
    authenticate,
    authorize
} from '../../middlewares/middleware.js';
import * as maintenanceSchedule from '../../models/planning/maintenance-schedule.model.js';
import { maintenanceWeeks, buildMaintenanceMatrix } from './maintenance-weekly.js';
import { todayInVietnam } from '../../utils/postgres.js';
import maintenanceScheduleRoute from './maintenance-schedule.route.js';

const router = express.Router();
router.use(authenticate, authorize(['ADMIN', 'USER1', 'SYSADMIN']));
router.use('/api/maintenance-schedule', maintenanceScheduleRoute);
router.get('/', renderMaintenanceSchedule);
async function renderMaintenanceSchedule(req, res, next) {
    const today = todayInVietnam();
    const rawYear = String(req.query.year || today.slice(0, 4));
    const year = /^\d{4}$/.test(rawYear) && Number(rawYear) >= 1900 && Number(rawYear) <= 2100 ? Number(rawYear) : Number(today.slice(0, 4));
    const rawMonth = String(req.query.month || '');
    const month = /^(0[1-9]|1[0-2])$/.test(rawMonth) ? rawMonth : '';
    const weeks = maintenanceWeeks(year, month, today);
    const rangeStart = weeks[0].start;
    const rangeEnd = weeks[weeks.length - 1].end;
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
        const dailyView = buildMaintenanceMatrix(weeks, occurrences, plans, filters.teamId);
        return res.render('planning/maintenance-schedule', {
            title: 'Weekly schedule | Maintenance Planning',
            planningPage: true,
            maintenanceSchedulePage: true,
            setupRequired: false,
            year, month,
            today,
            filters: { team: filters.teamId || '', status: filters.status },
            assets,
            teams,
            technicians,
            matrixWeeks: dailyView.weeks,
            matrixRows: dailyView.rows,
            planTableRows: dailyView.planTableRows,
            matrixColumnCount: dailyView.columnCount
        });
    } catch (error) {
        if (error.code === '42P01' || error.code === '3F000') {
            return res.render('planning/maintenance-schedule', {
                title: 'Weekly schedule | Maintenance Planning',
                planningPage: true,
                maintenanceSchedulePage: true,
                setupRequired: true,
                year, month,
                today,
                filters: { team: filters.teamId || '', status: filters.status },
                assets: [], teams: [], technicians: []
            });
        }
        return next(error);
    }
}

/** Cộng hoặc trừ ngày trên chuỗi ngày ISO. */
function dateOffset(value, offset) {
    const date = new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
}

export default router;
