import express from 'express';
import axios from 'axios';
import cors from 'cors'; // Khuyên dùng để tránh lỗi CORS khi frontend gọi
import dotenv from 'dotenv';
import { getPowerMeterStatuses } from '../../models/pm.model.js';
import { createPowerMeterRealtimeService } from '../../models/powermeter/powermeter-realtime.service.js';
import { getLatestEVNEnergy } from '../../models/evn.model.js';
import { getLatest5MinPower } from '../../models/solar.model.js';
import { authenticate } from '../../middlewares/middleware.js';
import kpiApiRoute from './kpi-api.route.js';
import meterApiRoute from './meter-api.route.js';
import { createPowerMeterRealtimeRoute } from './realtime.route.js';
import reportApiRoute from './report-api.route.js';

dotenv.config();

const router = express.Router();

router.use(cors({
    origin: '*',
    credentials: true
}))

const PYTHON_API_URL = process.env.PYTHON_API_URL || 'http://localhost:5001';
const POLL_INTERVAL_MS = parseInt(process.env.POLL_INTERVAL_MS || '2000', 10);

const realtimeService = createPowerMeterRealtimeService({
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
    realtimeService,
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

router.get('/api/solar-latest-power', async (req, res) => {
    try {
        const row = await getLatest5MinPower();
        if (!row) {
            return res.json({ success: false, data: null });
        }

        const solar = wattsToKilowatts(row.solar_power_w);
        const total = wattsToKilowatts(row.total_power_w);
        const evn = roundPower(total - solar);

        res.json({
            success: true,
            data: {
                total,
                solar,
                evn,
                time_label: row.time_label || formatTimeLabel(row.record_datetime)
            }
        });
    } catch (err) {
        console.error('API /powermeter/api/solar-latest-power error', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

function formatTimeLabel(value) {
    const match = String(value).match(/(\d{2}):(\d{2})/);
    if (match) return `${match[1]}:${match[2]}`;

    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) {
        return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
    }

    return String(value);
}

function wattsToKilowatts(value) {
    return roundPower((Number(value) || 0) / 1000);
}

function roundPower(value) {
    return Math.round(value * 10) / 10;
}

// --- QUAN TRỌNG: KHỞI ĐỘNG ---
realtimeService.start();

export default router;
