import express from 'express';
import axios from 'axios';
import cors from 'cors'; // Khuyên dùng để tránh lỗi CORS khi frontend gọi
import dotenv from 'dotenv';
import {
    getCompanyElectricityConsumptionMonth,
    getCompanyElectricityConsumptionToday
} from '../../models/electricity/electricity.service.js';
import {
    getLocations,
    getPowerMeterStatuses
} from '../../models/electricity/powermeter.model.js';
import { createPowerMeterRealtimeService } from '../../models/electricity/powermeter-realtime.service.js';
import { getLatestEVNEnergy } from '../../models/electricity/evn.model.js';
import {
    getHourlyCostBreakdown,
    getMonthlyDailyCostBreakdown
} from '../../models/electricity/powermeter-kpi.model.js';
import { authenticate } from '../../middlewares/middleware.js';
import kpiApiRoute from './api-kpi.route.js';
import meterApiRoute from './api-meter.route.js';
import { createPowerMeterRealtimeRoute } from './realtime.route.js';
import reportApiRoute from './api-report.route.js';

dotenv.config();

const router = express.Router();

function disableCache(req, res, next) {
    res.setHeader('Cache-Control', 'no-store');
    next();
}

router.use(cors({
    origin: '*',
    credentials: true
}))

const PYTHON_API_URL = process.env.PYTHON_API_URL || 'http://localhost:5001';
const POLL_INTERVAL_MS = parseInt(process.env.POLL_INTERVAL_MS || '2000', 10);

export const powermeterRealtimeService = createPowerMeterRealtimeService({
    configProvider: async () => {
        console.log(`[Startup] Fetching config from Python (${PYTHON_API_URL})...`);
        const response = await axios.get(`${PYTHON_API_URL}/powermeter_config`, { timeout: 5000 });
        return response.data && response.data.powermeter_config;
    },
    dataProvider: async () => {
        const response = await axios.get(`${PYTHON_API_URL}/powermeter_data`, { timeout: 2000 });
        return response.data && response.data.powermeter_states;
    },
    statusProvider: getPowerMeterStatuses,
    intervalMs: POLL_INTERVAL_MS
});
const realtimeRoute = createPowerMeterRealtimeRoute({
    realtimeService: powermeterRealtimeService,
    evnEnergyProvider: getLatestEVNEnergy
});

// --- CÁC API ENDPOINT CHO FRONTEND (Lấy từ RAM, cực nhanh) ---

// Disable cache
router.use(disableCache);

router.get('/', disableCache, authenticate, (req, res) => {
    res.render('electricity/index');
});

router.get('/kpi', disableCache, authenticate, (req, res) => {
    res.render('electricity/cost-analytics');
});

router.get('/report', disableCache, authenticate, (req, res) => {
    res.render('electricity/report');
});

router.use('/', realtimeRoute);

router.use('/api', authenticate);
router.get('/api/consumption/today', async (req, res) => {
    try {
        const data = await getCompanyElectricityConsumptionToday({
            date: req.query.date || undefined,
            compareDate: req.query.compareDate || undefined,
            locationsProvider: getLocations,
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
        const data = await getCompanyElectricityConsumptionMonth({
            yearMonth: req.query.yearMonth || undefined,
            locationsProvider: getLocations,
            monthDailyBreakdownProvider: getMonthlyDailyCostBreakdown
        });
        res.json(data);
    } catch (err) {
        console.error('[Electricity API] consumption/month error', err);
        res.status(500).json({ error: err.message });
    }
});

router.use('/api', meterApiRoute);
router.use('/api/kpi', kpiApiRoute);
router.use('/api/report', reportApiRoute);

export default router;
