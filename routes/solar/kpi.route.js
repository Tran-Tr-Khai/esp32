import express from 'express';

import {
    getDailyMetrics,
    getMonthlySummary,
    getYearlySummary
} from '../../models/solar/solar.model.js';
import {
    getSolarDailyKpi,
    getSolarMonthlyKpi,
    getSolarYearlyKpi
} from '../../services/solar/solar.service.js';
import { todayInVietnam } from '../../utils/postgres.js';

const router = express.Router();

router.get('/daily', async (req, res) => {
    try {
        res.json(await getSolarDailyKpi({
            date: req.query.date || todayInVietnam(),
            dailyMetricsProvider: getDailyMetrics
        }));
    } catch (error) {
        console.error('[Solar API] kpis/daily error', error);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.get('/monthly', async (req, res) => {
    try {
        const [currentYear, currentMonth] = todayInVietnam().split('-').map(Number);
        res.json(await getSolarMonthlyKpi({
            year: Number.parseInt(req.query.year, 10) || currentYear,
            month: Number.parseInt(req.query.month, 10) || currentMonth,
            monthlySummaryProvider: getMonthlySummary
        }));
    } catch (error) {
        console.error('[Solar API] kpis/monthly error', error);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.get('/yearly', async (req, res) => {
    try {
        const year = Number.parseInt(req.query.year, 10) || Number(todayInVietnam().slice(0, 4));
        res.json(await getSolarYearlyKpi({ year, yearlySummaryProvider: getYearlySummary }));
    } catch (error) {
        console.error('[Solar API] kpis/yearly error', error);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

export default router;
