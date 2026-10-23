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
    buildDailyMetricsResponse,
    buildFiveMinuteChartResponse,
    buildMonthlySummaryResponse,
    buildSolarBarChartResponse,
    buildYearlySummaryResponse,
    getSolarGenerationMonth,
    getSolarGenerationToday,
    getSolarLatestPower
} from '../../models/solar/solar-response.js';
import { todayInVietnam } from '../../utils/postgres.js';

const router = express.Router();

router.use(authenticate, authorize(['ADMIN', 'SYSADMIN']));

router.get('/', (req, res) => {
    res.locals.pageTitle = 'Solar Dashboard';
    res.render('solar/index');
});

router.get('/api/kpis/daily', async (req, res) => {
    try {
        const date = req.query.date || todayInVietnam();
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
        console.error('[Solar API] kpis/daily error', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.get('/api/kpis/monthly', async (req, res) => {
    try {
        const [currentYear, currentMonth] = todayInVietnam().split('-').map(Number);
        const year = Number.parseInt(req.query.year, 10) || currentYear;
        const month = Number.parseInt(req.query.month, 10) || currentMonth;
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
        console.error('[Solar API] kpis/monthly error', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.get('/api/kpis/yearly', async (req, res) => {
    try {
        const currentYear = Number(todayInVietnam().slice(0, 4));
        const year = Number.parseInt(req.query.year, 10) || currentYear;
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
        console.error('[Solar API] kpis/yearly error', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.get('/api/charts/power', async (req, res) => {
    try {
        const date = req.query.date || todayInVietnam();
        const rows = await get5MinData(date);
        res.json(buildFiveMinuteChartResponse(rows));
    } catch (err) {
        console.error('[Solar API] charts/power error', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.get('/api/charts/production', async (req, res) => {
    try {
        const [currentYear, currentMonth] = todayInVietnam().split('-').map(Number);
        const mode = req.query.mode || 'daily';
        const year = Number.parseInt(req.query.year, 10) || currentYear;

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

        const month = Number.parseInt(req.query.month, 10) || currentMonth;
        const rows = await getDailyMetricsForMonth(year, month);

        return res.json(
            buildSolarBarChartResponse({
                mode,
                labels: rows.map((row) => new Date(row.record_date).getDate().toString()),
                rows
            })
        );
    } catch (err) {
        console.error('[Solar API] charts/production error', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.get('/api/charts/generation/today', async (req, res) => {
    try {
        const data = await getSolarGenerationToday({
            date: req.query.date || todayInVietnam(),
            hourlyGenerationProvider: getHourlyGeneration
        });
        res.json(data);
    } catch (err) {
        console.error('[Solar API] charts/generation/today error', err);
        res.status(500).json({ error: err.message });
    }
});

router.get('/api/charts/generation/month', async (req, res) => {
    try {
        const data = await getSolarGenerationMonth({
            yearMonth: req.query.yearMonth || todayInVietnam().slice(0, 7),
            dailyMetricsForMonthProvider: getDailyMetricsForMonth
        });
        res.json(data);
    } catch (err) {
        console.error('[Solar API] charts/generation/month error', err);
        res.status(500).json({ error: err.message });
    }
});

router.get('/api/power/latest', async (req, res) => {
    try {
        res.json(
            await getSolarLatestPower({
                latestPowerProvider: getLatest5MinPower
            })
        );
    } catch (err) {
        console.error('[Solar API] power/latest error', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

export default router;
