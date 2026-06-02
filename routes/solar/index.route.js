import express from 'express';
import { authenticate } from '../../middlewares/middleware.js';
import { getDailyMetrics, getDailyMetricsRange, get5MinData, getMonthlySummary, getDailyMetricsForMonth, getMonthlyMetricsForYear, getYearlySummary } from '../../models/solar.model.js';

const router = express.Router();

// Disable caching for GET HTML views
router.use((req, res, next) => {
    if (req.method === 'GET') {
        const isApiRequest = req.path.startsWith('/api/');
        if (!isApiRequest) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
        }
    }
    next();
});

// ============== PAGE RENDER ==============

router.get('/', authenticate, (req, res) => {
    try {
        res.render('solar/index.hbs');
    } catch (e) {
        console.error('Render solar view error', e);
        res.status(500).send('Internal Server Error');
    }
});

// ============== API ENDPOINTS ==============

/**
 * GET /solar/api/daily?date=YYYY-MM-DD
 * Lấy daily metrics cho dashboard KPI
 */
router.get('/api/daily', authenticate, async (req, res) => {
    try {
        const date = req.query.date || new Date().toISOString().slice(0, 10);
        const data = await getDailyMetrics(date);
        if (!data) {
            return res.json({ success: false, message: 'No data for this date', data: null });
        }
        
        // Tính toán thêm các KPI dẫn xuất
        const meterProd = data.meter_production_kwh || 0;
        const evnExport = data.evn_export_kwh || 0;
        const evnImport = data.evn_import_kwh || 0;
        
        const selfConsumption = meterProd - evnExport;
        const totalDemand = selfConsumption + evnImport;
        const selfSufficiencyRate = totalDemand > 0 ? (selfConsumption / totalDemand * 100) : 0;
        
        res.json({
            success: true,
            data: {
                ...data,
                self_consumption_kwh: Math.round(selfConsumption * 100) / 100,
                self_sufficiency_pct: Math.round(selfSufficiencyRate * 100) / 100,
                total_demand_kwh: Math.round(totalDemand * 100) / 100
            }
        });
    } catch (err) {
        console.error('API /solar/api/daily error', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

/**
 * GET /solar/api/daily-range?from=YYYY-MM-DD&to=YYYY-MM-DD
 * Lấy daily metrics theo khoảng thời gian
 */
router.get('/api/daily-range', authenticate, async (req, res) => {
    try {
        const from = req.query.from;
        const to = req.query.to;
        if (!from || !to) {
            return res.status(400).json({ success: false, message: 'Missing from/to params' });
        }
        const data = await getDailyMetricsRange(from, to);
        res.json({ success: true, data });
    } catch (err) {
        console.error('API /solar/api/daily-range error', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

/**
 * GET /solar/api/chart-5min?date=YYYY-MM-DD
 * Lấy dữ liệu 5 phút cho Area Chart
 */
router.get('/api/chart-5min', authenticate, async (req, res) => {
    try {
        const date = req.query.date || new Date().toISOString().slice(0, 10);
        const rows = await get5MinData(date);
        const labels = rows.map(row => row.time_label || formatTimeLabel(row.record_datetime));
        const solar = rows.map(row => wattsToKilowatts(row.solar_power_w));
        const total = rows.map(row => wattsToKilowatts(row.total_power_w));
        const evn = total.map((value, index) => roundPower(value - solar[index]));

        res.json({ success: true, labels, total, solar, evn });
    } catch (err) {
        console.error('API /solar/api/chart-5min error', err);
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

/**
 * GET /solar/api/monthly?year=YYYY&month=MM
 * Lấy tổng hợp tháng
 */
router.get('/api/monthly', authenticate, async (req, res) => {
    try {
        const now = new Date();
        const year = parseInt(req.query.year) || now.getFullYear();
        const month = parseInt(req.query.month) || (now.getMonth() + 1);
        const data = await getMonthlySummary(year, month);
        res.json({ success: true, data });
    } catch (err) {
        console.error('API /solar/api/monthly error', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

/**
 * GET /solar/api/bar-chart?mode=monthly&year=YYYY&month=MM
 * GET /solar/api/bar-chart?mode=yearly&year=YYYY
 * Lấy dữ liệu cho stacked bar chart (solar used + surplus solar)
 */
router.get('/api/bar-chart', authenticate, async (req, res) => {
    try {
        const now = new Date();
        const mode = req.query.mode || 'monthly';
        const year = parseInt(req.query.year) || now.getFullYear();
        const ESCO_PRICE = 1657.5;

        if (mode === 'yearly') {
            const rows = await getMonthlyMetricsForYear(year);
            const MONTH_NAMES = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
            const labels = rows.map(r => MONTH_NAMES[(r.month || 1) - 1]);
            const solarUsed  = rows.map(r => Math.max(0, Math.round(((r.meter_production_kwh || 0) - (r.evn_export_kwh || 0)) * 100) / 100));
            const surplus    = rows.map(r => Math.round((r.evn_export_kwh || 0) * 100) / 100);
            const solarTotal = rows.map((_, i) => Math.round((solarUsed[i] + surplus[i]) * 100) / 100);
            return res.json({ success: true, mode, labels, solarUsed, surplus, solarTotal });
        }

        // mode === 'monthly'
        const month = parseInt(req.query.month) || (now.getMonth() + 1);
        const rows = await getDailyMetricsForMonth(year, month);
        const labels    = rows.map(r => new Date(r.record_date).getDate().toString());
        const solarUsed = rows.map(r => Math.max(0, Math.round(((r.meter_production_kwh || 0) - (r.evn_export_kwh || 0)) * 100) / 100));
        const surplus   = rows.map(r => Math.round((r.evn_export_kwh || 0) * 100) / 100);
        const solarTotal = rows.map((_, i) => Math.round((solarUsed[i] + surplus[i]) * 100) / 100);
        return res.json({ success: true, mode, labels, solarUsed, surplus, solarTotal });
    } catch (err) {
        console.error('API /solar/api/bar-chart error', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

/**
 * GET /solar/api/yearly?year=YYYY
 * Lấy tổng hợp KPI cho cả năm
 */
router.get('/api/yearly', authenticate, async (req, res) => {
    try {
        const now = new Date();
        const year = parseInt(req.query.year) || now.getFullYear();
        const data = await getYearlySummary(year);
        if (!data) return res.json({ success: false, message: 'No data for this year', data: null });

        const meterProd = data.total_meter_kwh || 0;
        const evnExport = data.total_evn_export || 0;
        const evnImport = data.total_evn_import || 0;
        const selfConsumption = meterProd - evnExport;
        const totalDemand = selfConsumption + evnImport;
        const selfSufficiencyRate = totalDemand > 0 ? (selfConsumption / totalDemand * 100) : 0;

        res.json({
            success: true,
            data: {
                ...data,
                self_consumption_kwh: Math.round(selfConsumption * 100) / 100,
                self_sufficiency_pct: Math.round(selfSufficiencyRate * 100) / 100,
                total_demand_kwh: Math.round(totalDemand * 100) / 100,
                evn_export_kwh: evnExport
            }
        });
    } catch (err) {
        console.error('API /solar/api/yearly error', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

export default router;
