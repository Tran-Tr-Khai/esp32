import express from 'express';

import { authenticate, authorize } from '../../middlewares/middleware.js';
import {
    get5MinData,
    getDailyMetrics,
    getDailyMetricsForMonth,
    getHourlyGeneration,
    getLatest5MinPower,
    getMonthlyMetricsForYear,
    getMonthlySummary,
    getYearlySummary
} from '../../models/solar/solar.model.js';
import {
    getSolarGenerationMonth,
    getSolarGenerationToday
} from '../../models/solar/solar-generation.service.js';
import { getSolarLatestPower } from '../../models/solar/solar-latest-power.service.js';
import {
    buildDailyMetricsResponse,
    buildFiveMinuteChartResponse,
    buildMonthlySummaryResponse,
    buildSolarBarChartResponse,
    buildYearlySummaryResponse
} from '../../models/solar/solar-summary.service.js';

const router = express.Router();

router.use(authenticate, authorize(['ADMIN', 'SYSADMIN']));

router.get('/', (req, res) => {
    res.locals.pageTitle = 'Solar Dashboard';
    res.render('solar/index');
});

router.get('/api/daily', async (req, res) => {
    try {
        const date = req.query.date || new Date().toISOString().slice(0, 10);
        const data = await getDailyMetrics(date);

        if (!data) {
            return res.json({
                success: false,
                message: 'No data for this date',
                data: null
            });
        }

        res.json({
            success: true,
            data: buildDailyMetricsResponse(data)
        });
    } catch (err) {
        console.error('[Solar API] daily error', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.get('/api/chart-5min', async (req, res) => {
    try {
        const date = req.query.date || new Date().toISOString().slice(0, 10);
        const rows = await get5MinData(date);
        res.json(buildFiveMinuteChartResponse(rows));
    } catch (err) {
        console.error('[Solar API] chart-5min error', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.get('/api/monthly', async (req, res) => {
    try {
        const now = new Date();
        const year = Number.parseInt(req.query.year, 10) || now.getFullYear();
        const month = Number.parseInt(req.query.month, 10) || now.getMonth() + 1;
        const data = await getMonthlySummary(year, month);

        if (!data) {
            return res.json({
                success: false,
                message: 'No data for this month',
                data: null
            });
        }

        res.json({
            success: true,
            data: buildMonthlySummaryResponse(data)
        });
    } catch (err) {
        console.error('[Solar API] monthly error', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.get('/api/bar-chart', async (req, res) => {
    try {
        const now = new Date();
        const mode = req.query.mode || 'daily';
        const year = Number.parseInt(req.query.year, 10) || now.getFullYear();

        if (mode === 'monthly') {
            const rows = await getMonthlyMetricsForYear(year);
            const monthNames = [
                'Jan',
                'Feb',
                'Mar',
                'Apr',
                'May',
                'Jun',
                'Jul',
                'Aug',
                'Sep',
                'Oct',
                'Nov',
                'Dec'
            ];

            return res.json(
                buildSolarBarChartResponse({
                    mode,
                    labels: rows.map((row) => monthNames[(row.month || 1) - 1]),
                    rows
                })
            );
        }

        const month = Number.parseInt(req.query.month, 10) || now.getMonth() + 1;
        const rows = await getDailyMetricsForMonth(year, month);

        return res.json(
            buildSolarBarChartResponse({
                mode,
                labels: rows.map((row) => new Date(row.record_date).getDate().toString()),
                rows
            })
        );
    } catch (err) {
        console.error('[Solar API] bar-chart error', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.get('/api/yearly', async (req, res) => {
    try {
        const now = new Date();
        const year = Number.parseInt(req.query.year, 10) || now.getFullYear();
        const data = await getYearlySummary(year);

        if (!data) {
            return res.json({
                success: false,
                message: 'No data for this year',
                data: null
            });
        }

        res.json({
            success: true,
            data: buildYearlySummaryResponse(data)
        });
    } catch (err) {
        console.error('[Solar API] yearly error', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.get('/api/generation/today', async (req, res) => {
    try {
        const data = await getSolarGenerationToday({
            date: req.query.date || undefined,
            hourlyGenerationProvider: getHourlyGeneration
        });
        res.json(data);
    } catch (err) {
        console.error('[Solar API] generation/today error', err);
        res.status(500).json({ error: err.message });
    }
});

router.get('/api/generation/month', async (req, res) => {
    try {
        const data = await getSolarGenerationMonth({
            yearMonth: req.query.yearMonth || undefined,
            dailyMetricsForMonthProvider: getDailyMetricsForMonth
        });
        res.json(data);
    } catch (err) {
        console.error('[Solar API] generation/month error', err);
        res.status(500).json({ error: err.message });
    }
});

router.get('/api/latest-power', async (req, res) => {
    try {
        res.json(
            await getSolarLatestPower({
                latestPowerProvider: getLatest5MinPower
            })
        );
    } catch (err) {
        console.error('[Solar API] latest-power error', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

export default router;
