import express from 'express';
import { authenticate } from '../../middlewares/middleware.js';
import {
    getHoursMachineWorkingByStatus,
    getListMachines,
    getTimeLineMachineWorking,
    getTimeMachineRunningInMonth,
    getTimeWorkshop2RunningInDate
} from '../../models/machine.model.js';
import { convertDateFormat } from '../../utils/helpers.js';

const router = express.Router();
const LOCAL_TIME_ZONE = 'Asia/Ho_Chi_Minh';

router.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api/')) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
    }
    next();
});

router.use('/api', authenticate);

router.get('/', authenticate, (_req, res) => {
    res.redirect(308, '/machine/weaving');
});

router.get('/weaving', authenticate, async (req, res) => {
    try {
        const machines = await getListMachines();
        res.render('machine/index.hbs', {
            machines,
            timeServer: new Date().toISOString(),
            dashboardModals: true,
            machineWeavingPage: true
        });
    } catch (error) {
        sendMachineError(res, error, 'Failed to load configuration');
    }
});

router.get('/api/weaving/workshop-2/performance', getWorkshopPerformance);
router.get('/api/weaving/machines/:machineId/performance', getMachinePerformance);
router.get('/api/weaving/machines/:machineId/timeline', getMachineTimeline);
router.get('/api/weaving/machines/:machineId/monthly-performance', getMachineMonthlyPerformance);

// Keep the previous endpoints working while clients migrate to the resource-based API names.
router.get('/api/workshop2/performance', (req, res) =>
    redirectWithQuery(req, res, '/machine/api/weaving/workshop-2/performance')
);
router.get('/api/:machineId/performance', (req, res) =>
    redirectWithQuery(
        req,
        res,
        `/machine/api/weaving/machines/${encodeURIComponent(req.params.machineId)}/performance`
    )
);
router.get('/api/:machineId/timeline', (req, res) =>
    redirectWithQuery(
        req,
        res,
        `/machine/api/weaving/machines/${encodeURIComponent(req.params.machineId)}/timeline`
    )
);
router.get('/api/:machineId/monthly-performance', (req, res) =>
    redirectWithQuery(
        req,
        res,
        `/machine/api/weaving/machines/${encodeURIComponent(req.params.machineId)}/monthly-performance`
    )
);

async function getWorkshopPerformance(req, res) {
    try {
        const { fromDate, toDate } = getDateRange(req.query);
        const excludeDates = getExcludeDates(req.query.exclude_date);
        const data = await getTimeWorkshop2RunningInDate(fromDate, toDate, excludeDates);
        res.json({ data });
    } catch (error) {
        sendMachineError(res, error);
    }
}

async function getMachinePerformance(req, res) {
    try {
        const machineId = getMachineId(req.params.machineId);
        const { fromDate, toDate } = getDateRange(req.query);
        const rows = await getHoursMachineWorkingByStatus(machineId, fromDate, toDate);

        const totals = rows.reduce(
            (result, row) => ({
                running: result.running + Number(row.running_hours || 0),
                stopped: result.stopped + Number(row.stopped_hours || 0),
                changeover: result.changeover + Number(row.changeover_hours || 0)
            }),
            { running: 0, stopped: 0, changeover: 0 }
        );

        res.json({
            workingTime: {
                percentRunning: Math.min(100, (totals.running / (24 * Math.max(rows.length, 1))) * 100).toFixed(2),
                timeRunning: totals.running,
                timeStopped: totals.stopped,
                timeChangeOver: totals.changeover
            }
        });
    } catch (error) {
        sendMachineError(res, error);
    }
}

async function getMachineTimeline(req, res) {
    try {
        const machineId = getMachineId(req.params.machineId);
        const date = getDate(req.query.date);
        res.json({ data: await getTimeLineMachineWorking(machineId, date) });
    } catch (error) {
        sendMachineError(res, error);
    }
}

async function getMachineMonthlyPerformance(req, res) {
    try {
        const machineId = getMachineId(req.params.machineId);
        const date = getDate(req.query.date);
        res.json({ data: await getTimeMachineRunningInMonth(machineId, date) });
    } catch (error) {
        sendMachineError(res, error);
    }
}

function redirectWithQuery(req, res, target) {
    const query = new URL(req.originalUrl, 'http://localhost').search;
    res.redirect(308, `${target}${query}`);
}

function getDate(value) {
    if (!value) return getLocalDate();

    const input = String(value).trim();
    const isoDate = /^\d{4}-\d{2}-\d{2}$/.test(input)
        ? input
        : /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(input)
          ? convertDateFormat(input)
          : null;

    if (!isoDate || !isValidDate(isoDate)) {
        throw new RequestError('Invalid date', 400);
    }
    return isoDate;
}

function getLocalDate() {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: LOCAL_TIME_ZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(new Date());
    const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    return `${values.year}-${values.month}-${values.day}`;
}

function getDateRange(query) {
    const today = getDate();
    const fromDate = getDate(query.from_date || today);
    const toDate = getDate(query.to_date || today);
    if (fromDate > toDate) throw new RequestError('Invalid date range', 400);

    return {
        fromDate,
        toDate
    };
}

function getExcludeDates(value) {
    const values = Array.isArray(value) ? value : value ? [value] : [];
    return values
        .flatMap((item) => String(item).split(','))
        .map((item) => item.trim())
        .filter(Boolean)
        .map(getDate);
}

function getMachineId(value) {
    const machineId = String(value || '').trim();
    if (!machineId || machineId.length > 100) {
        throw new RequestError('Invalid machine id', 400);
    }
    return machineId;
}

function isValidDate(value) {
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return (
        date.getUTCFullYear() === year &&
        date.getUTCMonth() === month - 1 &&
        date.getUTCDate() === day
    );
}

class RequestError extends Error {
    constructor(message, statusCode) {
        super(message);
        this.statusCode = statusCode;
    }
}

function sendMachineError(res, error, message = 'API failed') {
    console.error(`[machine] ${message}:`, error.message);
    res.status(error.statusCode || 500).json({
        error: error.statusCode ? error.message : 'Internal Server Error'
    });
}

export default router;
