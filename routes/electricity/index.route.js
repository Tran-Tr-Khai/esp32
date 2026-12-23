import express from 'express';
import dotenv from 'dotenv';
import {
    getCompanyElectricityConsumptionYear,
    getCompanyElectricityConsumptionMonth,
    getCompanyElectricityConsumptionToday
} from '../../services/electricity/electricity.service.js';
import {
    getDevices,
    getLocations
} from '../../models/electricity/powermeter.model.js';
import { getLatestEVNEnergy } from '../../models/electricity/evn.model.js';
import { isValidDateKey } from '../../utils/date-key.js';
import {
    getHourlyCostBreakdown,
    getMonthlyDailyCostBreakdown
} from '../../models/electricity/powermeter-kpi.model.js';
import { authenticate, authorize } from '../../middlewares/middleware.js';
import kpiRoute from './kpi.route.js';
import meterRoute from './meter.route.js';
import reportRoute from './report.route.js';

dotenv.config();

const router = express.Router();

function disableCache(req, res, next) {
    res.setHeader('Cache-Control', 'no-store');
    next();
}

function isValidYearMonth(value) {
    const match = String(value || '').match(/^(\d{4})-(0[1-9]|1[0-2])$/);
    const year = Number(match?.[1]);
    return Boolean(match) && year >= 2000 && year <= 2100;
}

// --- CÁC API ENDPOINT CHO FRONTEND (Lấy từ RAM, cực nhanh) ---

// Disable cache
router.use(disableCache);
router.use(authenticate, authorize(['ADMIN', 'SYSADMIN']));

router.get('/', (req, res) => {
    res.render('electricity/index');
});

router.get('/kpi', (req, res) => {
    res.render('electricity/cost-analytics');
});

router.get('/report', (req, res) => {
    res.render('electricity/report');
});

router.get('/api/evn/latest-energy', async (req, res) => {
    try {
        res.json(await getLatestEVNEnergy());
    } catch (err) {
        console.error('[Electricity API] evn/latest-energy error', err.message);
        res.status(500).json({ error: 'EVN data unavailable' });
    }
});

router.get('/api/consumption/today', async (req, res) => {
    try {
        if ((req.query.date && !isValidDateKey(req.query.date))
            || (req.query.compareDate && !isValidDateKey(req.query.compareDate))) {
            return res.status(400).json({ error: 'date and compareDate must be valid YYYY-MM-DD dates' });
        }
        const data = await getCompanyElectricityConsumptionToday({
            date: req.query.date || undefined,
            compareDate: req.query.compareDate || undefined,
            locationsProvider: getLocations,
            devicesProvider: getDevices,
            hourlyBreakdownProvider: getHourlyCostBreakdown
        });
        res.json(data);
    } catch (err) {
        console.error('[Electricity API] consumption/today error', err);
        res.status(500).json({ error: err.message });
    }
});

router.get('/api/consumption/month', async (req, res) => {
    try {
        if (req.query.yearMonth && !isValidYearMonth(req.query.yearMonth)) {
            return res.status(400).json({ error: 'yearMonth must be valid YYYY-MM' });
        }
        const data = await getCompanyElectricityConsumptionMonth({
            yearMonth: req.query.yearMonth || undefined,
            locationsProvider: getLocations,
            devicesProvider: getDevices,
            monthDailyBreakdownProvider: getMonthlyDailyCostBreakdown
        });
        res.json(data);
    } catch (err) {
        console.error('[Electricity API] consumption/month error', err);
        res.status(500).json({ error: 'Failed to load monthly consumption' });
    }
});

router.get('/api/consumption/year', async (req, res) => {
    const year = Number(req.query.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
        return res.status(400).json({ error: 'Invalid year' });
    }
    try {
        res.json(await getCompanyElectricityConsumptionYear({
            year,
            locationsProvider: getLocations,
            devicesProvider: getDevices,
            monthDailyBreakdownProvider: getMonthlyDailyCostBreakdown
        }));
    } catch (err) {
        console.error('[Electricity API] consumption/year error', err);
        res.status(500).json({ error: 'Failed to load yearly consumption' });
    }
});

router.use('/api', meterRoute);
router.use('/api/kpis', kpiRoute);
router.use('/api/reports', reportRoute);

export default router;
