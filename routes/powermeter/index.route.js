import express from 'express';
import expressWs from 'express-ws';
import axios from 'axios';
import cors from 'cors'; // Khuyên dùng để tránh lỗi CORS khi frontend gọi
import dotenv from 'dotenv';
import { getLocations, queryHourly, getAvailableParams, getDevices, queryRaw, getAllLocationsSummary, getDetailedHistory, getPowerMeterStatuses } from '../../models/pm.model.js';
import { getCostSummary, getDailyCostBreakdown, getPeriodCostBreakdown, getHourlyCostBreakdown, getMonthlyDailyCostBreakdown } from '../../models/pm_kpi.model.js';
import { getCompanyElectricityConsumptionMonth, getCompanyElectricityConsumptionToday } from '../../models/electricity/electricity.service.js';
import { getEVNParams, queryEVNHourly, queryEVNRaw, getLatestEVNEnergy, getEVNDetailedHistory } from '../../models/evn.model.js';
import { getEVNCostSummary, getEVNDailyCostBreakdown, getEVNPeriodCostBreakdown, getEVNHourlyCostBreakdown, getEVNMonthlyDailyCostBreakdown } from '../../models/evn_kpi.model.js';
import { getLatest5MinPower, getMonthlySummary as getSolarMonthlySummary } from '../../models/solar.model.js';
import { authenticate } from '../../middlewares/middleware.js';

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

// Trang chủ
router.get('/', authenticate, (req, res) => {
    res.render('powermeter/index'); // Giả sử bạn dùng view engine
});

// Trang KPI & Cost
router.get('/kpi', authenticate, (req, res) => {
    res.render('powermeter/kpi_cost');
});

// Trang Report & Data
router.get('/report', authenticate, (req, res) => {
    res.render('powermeter/report');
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

// API: list pm locations
router.get('/api/pm_locations', async (req, res) => {
    try {
        const list = await getLocations();
        // Add EVN as a special location
        const evnLocation = 'EVN (Electricity Company)';
        if (!list.includes(evnLocation)) {
            list.push(evnLocation);
        }
        res.json({ locations: list });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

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

// API: list devices (pm_id), optional filter by location
router.get('/api/pm_devices', async (req, res) => {
    try {
        const location = req.query.location || null;
        const list = await getDevices(location);
        res.json({ devices: list });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// API: list available parameters
router.get('/api/pm_params', async (req, res) => {
    try {
        const location = req.query.location || '';
        // Return EVN-specific params if EVN location is selected
        if (location.includes('EVN')) {
            const params = await getEVNParams();
            return res.json({ params });
        }
        const params = await getAvailableParams();
        res.json({ params });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// API: hourly timeseries aggregated by hour (00..23)
// query params: pm_id (preferred), pm_location, param, from (YYYY-MM-DD), to (YYYY-MM-DD)
router.get('/api/history', async (req, res) => {
    try {
        const pm_id = req.query.pm_id || null;
        const pm_location = req.query.pm_location || req.query.location || null;
        const param = req.query.param || 'power_total';
        let from = req.query.from;
        let to = req.query.to;

        if (!pm_id && !pm_location) return res.status(400).json({ error: 'pm_id or pm_location is required' });
        // default to today
        const today = new Date();
        const todayStr = today.toISOString().slice(0,10);
        from = from || todayStr;
        to = to || todayStr;

        // Handle EVN data source
        if (pm_location && pm_location.includes('EVN')) {
            const gran = (req.query.granularity || req.query.interval || '').toString().toLowerCase();
            const wantRaw = (gran === 'raw' || gran === '15' || gran === '15m') && param !== 'energy_kWh';
            
            if (wantRaw) {
                const rows = await queryEVNRaw(param, from, to);
                if (!rows || rows.length === 0) {
                    const fallback = await queryEVNHourly(param, from, to);
                    return res.json({ series: fallback });
                }
                return res.json({ series: rows });
            } else {
                const rows = await queryEVNHourly(param, from, to);
                return res.json({ series: rows });
            }
        }

        // build inclusive datetime range for the dates
        const fromDate = `${from} 00:00:00`;
        const toDate = `${to} 23:59:59`;

        // support raw timestamped data when client requests granularity=raw
        // However, if the requested parameter is cumulative energy ('energy_kWh'),
        // always use the specialized hourly energy delta aggregation (queryEnergyHourly)
        const gran = (req.query.granularity || req.query.interval || '').toString().toLowerCase();
        const wantRaw = (gran === 'raw' || gran === '15' || gran === '15m') && param !== 'energy_kWh';
        if (wantRaw) {
            const rows = await queryRaw(pm_id, pm_location, param, fromDate, toDate);
            if (!rows || rows.length === 0) {
                const fallback = await queryHourly(pm_id, pm_location, param, fromDate, toDate);
                return res.json({ series: fallback });
            }
            return res.json({ series: rows });
        } else {
            const rows = await queryHourly(pm_id, pm_location, param, fromDate, toDate);
            res.json({ series: rows });
        }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// API: KPI cost summary
router.get('/api/kpi/cost_summary', async (req, res) => {
    try {
        const location = req.query.location;
        // If client doesn't provide dates, default to current month range server-side
        if (!location) return res.status(400).json({ error: 'location is required' });

        const today = new Date();
        const toDate = req.query.date || req.query.to || today.toISOString().slice(0, 10);
        const fromDate = req.query.from || new Date(today.getFullYear(), today.getMonth(), 1).toISOString().slice(0, 10);
        const excludeDates = req.query.exclude ? req.query.exclude.split(',') : [];

        // Route to EVN or IoT based on location
        const summary = location.includes('EVN') 
            ? await getEVNCostSummary(fromDate, toDate, excludeDates)
            : await getCostSummary(location, fromDate, toDate, excludeDates);
        res.json(summary);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// API: KPI daily cost breakdown
router.get('/api/kpi/daily_breakdown', async (req, res) => {
    try {
        const location = req.query.location;
        // Default to today if date not provided
        if (!location) return res.status(400).json({ error: 'location is required' });
        const today = new Date().toISOString().slice(0, 10);
        const targetDate = req.query.date || today;

        // Route to EVN or IoT based on location
        const breakdown = location.includes('EVN')
            ? await getEVNDailyCostBreakdown(targetDate)
            : await getDailyCostBreakdown(location, targetDate);
        console.log('[KPI] daily_breakdown', { location, targetDate, rows: breakdown ? breakdown.length : 0 });
        res.json({ breakdown });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// API: KPI period cost breakdown
router.get('/api/kpi/period_breakdown', async (req, res) => {
    try {
        const location = req.query.location;
        if (!location) return res.status(400).json({ error: 'location is required' });
        const today = new Date();
        const toDate = req.query.to || today.toISOString().slice(0, 10);
        const fromDate = req.query.from || new Date(today.getFullYear(), today.getMonth(), 1).toISOString().slice(0, 10);
        const excludeDates = req.query.exclude ? req.query.exclude.split(',') : [];

        // Route to EVN or IoT based on location
        const breakdown = location.includes('EVN')
            ? await getEVNPeriodCostBreakdown(fromDate, toDate, excludeDates)
            : await getPeriodCostBreakdown(location, fromDate, toDate, excludeDates);
        console.log('[KPI] period_breakdown', { location, fromDate, toDate, excludeDates, rows: breakdown ? breakdown.length : 0 });
        res.json({ breakdown });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// API: KPI hourly cost breakdown (with comparison)
router.get('/api/kpi/hourly_breakdown', async (req, res) => {
    try {
        const location = req.query.location;
        if (!location) return res.status(400).json({ error: 'location is required' });
        const today = new Date().toISOString().slice(0, 10);
        const targetDate = req.query.date || today;
        const compareDate = req.query.compareDate || null;

        // Route to EVN or IoT based on location
        const breakdown = location.includes('EVN')
            ? await getEVNHourlyCostBreakdown(targetDate, compareDate)
            : await getHourlyCostBreakdown(location, targetDate, compareDate);
        console.log('[KPI] hourly_breakdown', { location, targetDate, compareDate, currentRows: breakdown.current.length, compareRows: breakdown.compare.length });
        res.json(breakdown);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// API: KPI monthly daily cost breakdown
router.get('/api/kpi/monthly_daily_breakdown', async (req, res) => {
    try {
        const location = req.query.location;
        if (!location) return res.status(400).json({ error: 'location is required' });
        const today = new Date();
        const yearMonth = req.query.yearMonth || `${today.getFullYear()}-${(today.getMonth() + 1).toString().padStart(2, '0')}`;

        // Route to EVN or IoT based on location
        const breakdown = location.includes('EVN')
            ? await getEVNMonthlyDailyCostBreakdown(yearMonth)
            : await getMonthlyDailyCostBreakdown(location, yearMonth);
        console.log('[KPI] monthly_daily_breakdown', { location, yearMonth, rows: breakdown.length });
        res.json({ breakdown });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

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

// API: KPI yearly cost history (monthly totals for last year and current year)
router.get('/api/kpi/yearly_cost_history', async (req, res) => {
    try {
        const location = req.query.location;
        if (!location) return res.status(400).json({ error: 'location is required' });

        const requestedYear = parseInt(req.query.year) || new Date().getFullYear();
        const prevYear = requestedYear - 1;

        const monthlySumForYear = async (year) => {
            const out = [];
            for (let m = 1; m <= 12; m++) {
                const ym = `${year}-${m.toString().padStart(2, '0')}`;
                const rows = location.includes('EVN')
                    ? await getEVNMonthlyDailyCostBreakdown(ym)
                    : await getMonthlyDailyCostBreakdown(location, ym);
                const monthTotal = (rows || []).reduce((s, r) => s + (r.cost || 0), 0);
                const monthKwh = (rows || []).reduce((s, r) => s + (r.kwh || 0), 0);
                out.push({ month: m, cost: Math.round(monthTotal), kwh: Math.round(monthKwh * 10) / 10 });
            }
            return out;
        };

        const [lastYearArr, currYearArr] = await Promise.all([
            monthlySumForYear(prevYear),
            monthlySumForYear(requestedYear)
        ]);

        res.json({ lastYear: lastYearArr, currentYear: currYearArr, lastYearLabel: prevYear.toString(), currentYearLabel: requestedYear.toString() });
    } catch (err) {
        console.error('[KPI] yearly_cost_history error', err);
        res.status(500).json({ error: err.message });
    }
});

// API: Report - Get all locations summary
router.get('/api/report/all_locations_summary', async (req, res) => {
    try {
        const reqMonth = req.query.month ? parseInt(req.query.month) : null;
        const reqYear = req.query.year ? parseInt(req.query.year) : null;

        const summary = await getAllLocationsSummary(reqMonth, reqYear);
        
        // Determine date range for EVN based on requested month/year
        const now = new Date();
        const targetYear = reqYear || now.getFullYear();
        const targetMonth = reqMonth ? reqMonth - 1 : now.getMonth(); // JS months 0-based
        const firstDay = new Date(targetYear, targetMonth, 1).toISOString().split('T')[0];
        const lastDay = new Date(targetYear, targetMonth + 1, 0).toISOString().split('T')[0];
        
        const evnBreakdown = await getEVNPeriodCostBreakdown(firstDay, lastDay);
        if (evnBreakdown && evnBreakdown.length > 0) {
            const totalCost = evnBreakdown.reduce((sum, item) => sum + (item.cost || 0), 0);
            const totalKwh = evnBreakdown.reduce((sum, item) => sum + (item.mwh * 1000 || 0), 0);
            
            summary.push({
                location: 'EVN',
                monthly_kwh: totalKwh,
                monthly_cost: totalCost
            });
        }

        // Add Solar totals (from solar model)
        try {
            const solarYear = reqYear || now.getFullYear();
            const solarMonth = reqMonth || (now.getMonth() + 1);
            const solarSummary = await getSolarMonthlySummary(solarYear, solarMonth);
            if (solarSummary) {
                const totalSolarKwh = Number(solarSummary.total_meter_kwh || 0);
                const ESCO_PRICE = 1657.5;
                const totalSolarCost = Math.round(totalSolarKwh * ESCO_PRICE);
                summary.push({
                    location: 'Solar',
                    monthly_kwh: totalSolarKwh,
                    monthly_cost: totalSolarCost
                });
            }
        } catch (e) {
            console.warn('[Report] failed to fetch solar monthly summary', e && e.message ? e.message : e);
        }

        // Sort by specific order (place EVN and Solar first)
        const order = ['EVN', 'Solar', 'Workshop 1', 'Workshop 2', 'Workshop 3', 'Workshop 4', 'Circulation', 'boiler', 'dirty water', 'Domitory'];
        summary.sort((a, b) => {
            let indexA = order.indexOf(a.location);
            let indexB = order.indexOf(b.location);
            if (indexA === -1) indexA = 999;
            if (indexB === -1) indexB = 999;
            return indexA - indexB;
        });

        res.json({ locations: summary });
    } catch (err) {
        console.error('[Report] all_locations_summary error:', err);
        res.status(500).json({ error: err.message });
    }
});

// API: Report - Get detailed history with JOIN
router.get('/api/report/detailed_history', async (req, res) => {
    try {
        const filters = {
            dateFrom: req.query.dateFrom,
            dateTo: req.query.dateTo,
            timeFrom: req.query.timeFrom,
            timeTo: req.query.timeTo,
            location: req.query.location || null,
            name: req.query.name || null,
            page: parseInt(req.query.page) || 1,
            pageSize: parseInt(req.query.pageSize) || 50
        };

        const result = await getDetailedHistory(filters);
        res.json(result);
    } catch (err) {
        console.error('[Report] detailed_history error:', err);
        res.status(500).json({ error: err.message });
    }
});

router.get('/api/report/evn_history', async (req, res) => {
    try {
        const filters = {
            dateFrom: req.query.dateFrom,
            dateTo:   req.query.dateTo,
            timeFrom: req.query.timeFrom,
            timeTo:   req.query.timeTo,
            page:     parseInt(req.query.page)     || 1,
            pageSize: parseInt(req.query.pageSize) || 50
        };
        const result = await getEVNDetailedHistory(filters);
        res.json(result);
    } catch (err) {
        console.error('[Report] evn_history error:', err);
        res.status(500).json({ error: err.message });
    }
});

// --- QUAN TRỌNG: KHỞI ĐỘNG ---
// Chạy hàm đồng bộ config khi server start
syncConfigFromPython();

export default router;
