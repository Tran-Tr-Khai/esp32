import express from 'express';
import axios from 'axios';
import cors from 'cors'; // Khuyên dùng để tránh lỗi CORS khi frontend gọi
import dotenv from 'dotenv';
import { getPowerMeterStatuses } from '../../models/pm.model.js';
import { createPowerMeterRealtimeService } from '../../models/powermeter/powermeter-realtime.service.js';
import { getLatestEVNEnergy } from '../../models/evn.model.js';
import { authenticate } from '../../middlewares/middleware.js';
import kpiApiRoute from './kpi-api.route.js';
import meterApiRoute from './meter-api.route.js';
import { createPowerMeterRealtimeRoute } from './realtime.route.js';
import reportApiRoute from './report-api.route.js';
import solarCompatApiRoute from './solar-compat-api.route.js';

dotenv.config();

const router = express.Router();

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
router.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

router.use('/', realtimeRoute);

router.use('/api', authenticate);
router.use('/api', meterApiRoute);
router.use('/api/kpi', kpiApiRoute);
router.use('/api/report', reportApiRoute);
router.use('/api', solarCompatApiRoute);

export default router;
