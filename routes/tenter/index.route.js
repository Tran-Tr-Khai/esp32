import express from 'express';
import multer from 'multer';
import { authenticate, authorize } from '../../middlewares/middleware.js';
import { getTenterSnapshot } from '../../models/tenter.model.js';
import {
    completeTenterRun,
    findTenterPlanOrder,
    getActiveTenterRuns,
    getTenterDashboardRuns,
    importTenterPlan,
    searchTenterPlanOrders,
    startTenterRun
} from '../../models/tenter-plan.model.js';
import { parseTenterPlanWorkbook } from './tenter-plan.parser.js';

const router = express.Router();
const planUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 20 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, callback) => {
        callback(null, /\.(xls|xlsx)$/i.test(file.originalname || ''));
    }
});
const managePlans = authorize(['ADMIN', 'SYSADMIN']);

router.use(authenticate);

function uploadPlanFile(req, res, next) {
    planUpload.single('file')(req, res, (error) => {
        if (error) return res.status(400).json({ error: error.message });
        if (!req.file)
            return res.status(400).json({ error: 'Hãy chọn file 7449 dạng XLS hoặc XLSX' });
        next();
    });
}

function userLabel(req) {
    return req.user?.username || req.user?.display_name || String(req.user?.id || '') || null;
}

function serializePlan(order) {
    if (!order) return null;
    return {
        ...order,
        planned_meters: Number(order.planned_meters),
        planned_rolls: Number(order.planned_rolls || 0)
    };
}

function reportRange(date, shift) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) {
        const error = new Error('Ngày báo cáo không hợp lệ');
        error.status = 400;
        throw error;
    }
    const ranges = {
        1: ['06:00:00', '14:00:00'],
        2: ['14:00:00', '22:00:00'],
        all: ['00:00:00', '24:00:00']
    };
    const [fromTime, toTime] = ranges[shift] || ranges.all;
    const from = `${date}T${fromTime}+07:00`;
    const end = new Date(`${date}T00:00:00+07:00`);
    if (toTime === '24:00:00') end.setUTCDate(end.getUTCDate() + 1);
    else {
        const [hours] = toTime.split(':').map(Number);
        end.setUTCHours(end.getUTCHours() + hours);
    }
    return { from, to: end.toISOString() };
}

router.get('/api/snapshot', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
        res.json(await getTenterSnapshot());
    } catch (error) {
        console.error('[Tenter] Snapshot failed:', error.message);
        res.status(503).json({ error: 'Tenter history unavailable' });
    }
});

router.post('/api/plans/preview', managePlans, uploadPlanFile, (req, res) => {
    try {
        res.json({
            filename: req.file.originalname,
            ...parseTenterPlanWorkbook(req.file.buffer, req.file.originalname)
        });
    } catch (error) {
        res.status(422).json({ error: error.message });
    }
});

router.post('/api/plans/import', managePlans, uploadPlanFile, async (req, res) => {
    try {
        const parsed = parseTenterPlanWorkbook(req.file.buffer, req.file.originalname);
        const imported = await importTenterPlan(parsed.orders, {
            filename: req.file.originalname,
            importedBy: userLabel(req)
        });
        res.json({
            filename: req.file.originalname,
            importedCount: imported.length,
            rowCount: parsed.rowCount,
            totalMeters: parsed.totalMeters,
            warnings: parsed.warnings
        });
    } catch (error) {
        console.error('[Tenter] Plan import failed:', error.message);
        res.status(error.status || 422).json({ error: error.message });
    }
});

router.get('/api/plans', async (req, res) => {
    try {
        res.json((await searchTenterPlanOrders(req.query.q || '')).map(serializePlan));
    } catch (error) {
        res.status(503).json({ error: error.message });
    }
});

router.get('/api/plans/:sop', async (req, res) => {
    try {
        const order = await findTenterPlanOrder(req.params.sop);
        if (!order)
            return res.status(404).json({ error: 'Không tìm thấy SOP trong kế hoạch đã upload' });
        res.json(serializePlan(order));
    } catch (error) {
        res.status(503).json({ error: error.message });
    }
});

router.get('/api/runs/active', async (_req, res) => {
    try {
        res.json((await getActiveTenterRuns()).map(serializePlan));
    } catch (error) {
        res.status(503).json({ error: error.message });
    }
});

router.post('/api/runs', async (req, res) => {
    try {
        const machineId = String(req.body?.machineId || '').trim();
        const sop = String(req.body?.sop || '').trim();
        if (!machineId || !sop) return res.status(400).json({ error: 'Thiếu máy hoặc SOP' });
        res.status(201).json(await startTenterRun({ machineId, sop, startedBy: userLabel(req) }));
    } catch (error) {
        res.status(error.status || 503).json({ error: error.message });
    }
});

router.post('/api/runs/:runId/complete', async (req, res) => {
    try {
        res.json(await completeTenterRun(req.params.runId, userLabel(req)));
    } catch (error) {
        res.status(error.status || 503).json({ error: error.message });
    }
});

router.get('/api/dashboard', async (req, res) => {
    try {
        const range = reportRange(String(req.query.date || ''), String(req.query.shift || 'all'));
        const machineId =
            req.query.machine && req.query.machine !== 'all' ? String(req.query.machine) : null;
        const runs = (await getTenterDashboardRuns({ ...range, machineId })).map((run) => ({
            ...run,
            actual_meters: Number(run.actual_meters),
            planned_meters: Number(run.planned_meters)
        }));
        res.json({ date: req.query.date, shift: req.query.shift || 'all', runs });
    } catch (error) {
        res.status(error.status || 503).json({ error: error.message });
    }
});

router.get('/plans', managePlans, (_req, res) => {
    res.render('tenter/plans');
});

router.get('/dashboard', (_req, res) => {
    res.render('tenter/dashboard');
});

router.get('/', (req, res) => {
    // Keep old mock links from becoming a second Tenter entry point now that
    // the page always uses the realtime collector and PostgreSQL history.
    if (Object.prototype.hasOwnProperty.call(req.query, 'mock')) {
        return res.redirect('/tenter');
    }
    res.render('tenter/index');
});

export default router;
