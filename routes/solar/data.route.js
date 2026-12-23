import express from 'express';

import {
    get5MinData,
    getDailyMetricsForMonth,
    getHourlyGeneration,
    getLatest5MinPower,
    getMonthlyMetricsForYear
} from '../../models/solar/solar.model.js';
import {
    buildFiveMinuteChartResponse,
    getSolarGenerationMonth,
    getSolarGenerationToday,
    getSolarLatestPower,
    getSolarProductionChart
} from '../../services/solar/solar.service.js';
import { todayInVietnam } from '../../utils/postgres.js';

const router = express.Router();

router.get('/charts/power', async (req, res) => {
    try {
        const date = req.query.date || todayInVietnam();
        res.json(buildFiveMinuteChartResponse(await get5MinData(date), date));
    } catch (error) {
        console.error('[Solar API] charts/power error', error);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.get('/charts/production', async (req, res) => {
    try {
        const [currentYear, currentMonth] = todayInVietnam().split('-').map(Number);
        res.json(await getSolarProductionChart({
            mode: req.query.mode || 'daily',
            year: Number.parseInt(req.query.year, 10) || currentYear,
            month: Number.parseInt(req.query.month, 10) || currentMonth,
            monthlyMetricsForYearProvider: getMonthlyMetricsForYear,
            dailyMetricsForMonthProvider: getDailyMetricsForMonth
        }));
    } catch (error) {
        console.error('[Solar API] charts/production error', error);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.get('/charts/generation/today', async (req, res) => {
    try {
        res.json(await getSolarGenerationToday({
            date: req.query.date || todayInVietnam(),
            hourlyGenerationProvider: getHourlyGeneration
        }));
    } catch (error) {
        console.error('[Solar API] charts/generation/today error', error);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.get('/charts/generation/month', async (req, res) => {
    try {
        res.json(await getSolarGenerationMonth({
            yearMonth: req.query.yearMonth || todayInVietnam().slice(0, 7),
            dailyMetricsForMonthProvider: getDailyMetricsForMonth
        }));
    } catch (error) {
        console.error('[Solar API] charts/generation/month error', error);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.get('/power/latest', async (req, res) => {
    try {
        res.json(await getSolarLatestPower({ latestPowerProvider: getLatest5MinPower }));
    } catch (error) {
        console.error('[Solar API] power/latest error', error);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

export default router;
