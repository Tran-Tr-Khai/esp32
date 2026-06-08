import express from 'express';

import { authenticate, authorize } from '../../middlewares/middleware.js';
import {
    getDailyMetricsForMonth,
    getHourlyGeneration,
    getLatest5MinPower
} from '../../models/solar.model.js';
import {
    getSolarGenerationMonth,
    getSolarGenerationToday
} from '../../models/solar/solar-generation.service.js';
import { getSolarLatestPower } from '../../models/solar/solar-latest-power.service.js';

const router = express.Router();

router.use(authenticate, authorize(['ADMIN', 'SYSADMIN']));

router.get('/generation/today', async (req, res) => {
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

router.get('/generation/month', async (req, res) => {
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

router.get('/latest-power', async (req, res) => {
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
