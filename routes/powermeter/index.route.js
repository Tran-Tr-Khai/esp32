import express from 'express';
import expressWs from 'express-ws';
import axios from 'axios';
import cors from 'cors'; // Khuyên dùng để tránh lỗi CORS khi frontend gọi
import dotenv from 'dotenv';
import { getLocations, getPowerMeterStatuses } from '../../models/pm.model.js';
import { getHourlyCostBreakdown, getMonthlyDailyCostBreakdown } from '../../models/pm_kpi.model.js';
import { getCompanyElectricityConsumptionMonth, getCompanyElectricityConsumptionToday } from '../../models/electricity/electricity.service.js';
import { getLatestEVNEnergy } from '../../models/evn.model.js';
import { getLatest5MinPower } from '../../models/solar.model.js';
import { authenticate } from '../../middlewares/middleware.js';
import kpiApiRoute from './kpi-api.route.js';
import meterApiRoute from './meter-api.route.js';
import reportApiRoute from './report-api.route.js';

dotenv.config();

const router = express.Router();

router.use(cors({
    origin: '*',
    credentials: true
}))

expressWs(router); // Kích hoạt WebSocket

const PYTHON_API_URL = process.env.PYTHON_API_URL || 'http://localhost:5001';
const POLL_INTERVAL_MS = parseInt(process.env.POLL_INTERVAL_MS || '2000', 10);

// Giữ bản sao dữ liệu mới nhất để phục vụ hiển thị
let systemState = {
    powermeter_config: {}, 
    powermeter_data: {},   
    last_updated: null
};

/**
 * Khởi tạo hệ thống: Lấy cấu hình máy từ Python
 * Node.js không cần chọc DB, nó hỏi Python: "Có bao nhiêu máy?"
 */
async function syncConfigFromPython() {
    try {
        console.log(`[Startup] Fetching config from Python (${PYTHON_API_URL})...`);
        const resp = await axios.get(`${PYTHON_API_URL}/powermeter_config`, { timeout: 5000 });
        if (resp.data && resp.data.powermeter_config) {
            systemState.powermeter_config = resp.data.powermeter_config;
            console.log(`[Startup] Config synced: ${Object.keys(systemState.powermeter_config).length} meters.`);
        }
    } catch (e) {
        console.error('[Startup] Failed to sync config from Python. Is Python running?', e.message);
        // Thử lại sau 5 giây nếu thất bại
        setTimeout(syncConfigFromPython, 5000);
    }
}

/**
 * Vòng lặp Polling: Lấy dữ liệu realtime từ Python
 */
async function pollDataFromPython() {
    try {
        const resp = await axios.get(`${PYTHON_API_URL}/powermeter_data`, { timeout: 2000 });
        if (resp.data && resp.data.powermeter_states) {
            systemState.powermeter_data = resp.data.powermeter_states;
            systemState.last_updated = new Date().toISOString();
            
            // Get device online/offline statuses
            const deviceStatuses = await getPowerMeterStatuses();
            
            // Broadcast ngay lập tức cho các client đang xem
            broadcastToClients('powermeter_update', {
                current_time: systemState.last_updated,
                powermeter_states: systemState.powermeter_data,
                device_statuses: deviceStatuses
            });
        }
    } catch (e) {
        // Lỗi timeout hoặc Python chết thì chỉ log nhẹ, không crash app
        // console.warn('Polling miss:', e.message);
    }
}

// Bắt đầu vòng lặp polling
setInterval(pollDataFromPython, POLL_INTERVAL_MS);

/**
 * 3. Quản lý WebSocket
 */
const wsClients = new Set();

function broadcastToClients(type, payload) {
    if (wsClients.size === 0) return; // Không có ai xem thì không cần gửi
    const msg = JSON.stringify({ type, payload });
    for (const ws of wsClients) {
        if (ws.readyState === ws.OPEN) {
            ws.send(msg);
        }
    }
}

if (router.ws) {
    router.ws('/ws', async (ws, req) => {
        wsClients.add(ws);
        console.log(`Client connected. Total: ${wsClients.size}`);
        
        // Khi mới connect, gửi ngay dữ liệu hiện có (để giao diện không bị trắng chờ 2s)
        try {
            const deviceStatuses = await getPowerMeterStatuses();
            ws.send(JSON.stringify({
                type: 'powermeter_update',
                payload: {
                    current_time: systemState.last_updated,
                    powermeter_states: systemState.powermeter_data,
                    device_statuses: deviceStatuses
                }
            }));
        } catch (err) {
            // Fallback without statuses if error occurs
            ws.send(JSON.stringify({
                type: 'powermeter_update',
                payload: {
                    current_time: systemState.last_updated,
                    powermeter_states: systemState.powermeter_data
                }
            }));
        }

        ws.on('close', () => wsClients.delete(ws));
    });
}

// --- CÁC API ENDPOINT CHO FRONTEND (Lấy từ RAM, cực nhanh) ---

// Disable cache
router.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

// API lấy dữ liệu realtime (cho Frontend polling nếu không dùng WS)
router.get('/powermeter_data', authenticate, async (req, res) => {
    try {
        const evnEnergy = await getLatestEVNEnergy();
        const deviceStatuses = await getPowerMeterStatuses();
        res.json({
            current_time: systemState.last_updated,
            powermeter_states: systemState.powermeter_data,
            evn_energy: evnEnergy,
            device_statuses: deviceStatuses
        });
    } catch (error) {
        console.error('Error fetching data:', error);
        res.json({
            current_time: systemState.last_updated,
            powermeter_states: systemState.powermeter_data
        });
    }
});

router.get('/powermeter_config', authenticate, (req, res) => {
    res.json({ powermeter_config: systemState.powermeter_config });
});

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

// API: company electricity consumption, aggregated from Electric Station 1 + 2.
router.get('/api/electricity/consumption/today', async (req, res) => {
    try {
        const data = await getCompanyElectricityConsumptionToday({
            date: req.query.date || undefined,
            compareDate: req.query.compareDate || undefined,
            locationsProvider: getLocations,
            hourlyBreakdownProvider: getHourlyCostBreakdown
        });
        res.json(data);
    } catch (err) {
        console.error('[Electricity] consumption/today error', err);
        res.status(500).json({ error: err.message });
    }
});

router.get('/api/electricity/consumption/month', async (req, res) => {
    try {
        const data = await getCompanyElectricityConsumptionMonth({
            yearMonth: req.query.yearMonth || undefined,
            locationsProvider: getLocations,
            monthDailyBreakdownProvider: getMonthlyDailyCostBreakdown
        });
        res.json(data);
    } catch (err) {
        console.error('[Electricity] consumption/month error', err);
        res.status(500).json({ error: err.message });
    }
});

// --- QUAN TRỌNG: KHỞI ĐỘNG ---
// Chạy hàm đồng bộ config khi server start
syncConfigFromPython();

export default router;
