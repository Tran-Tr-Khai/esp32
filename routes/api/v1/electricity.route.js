import express from 'express';

import { authenticate } from '../../../middlewares/middleware.js';
import {
    getCompanyElectricityConsumptionMonth,
    getCompanyElectricityConsumptionToday
} from '../../../models/electricity/electricity.service.js';
import { getLocations } from '../../../models/pm.model.js';
import {
    getHourlyCostBreakdown,
    getMonthlyDailyCostBreakdown
} from '../../../models/pm_kpi.model.js';

const router = express.Router();

router.use(authenticate);

router.get('/consumption/today', async (req, res) => {
    try {
        const data = await getCompanyElectricityConsumptionToday({
            date: req.query.date || undefined,
            compareDate: req.query.compareDate || undefined,
            locationsProvider: getLocations,
            hourlyBreakdownProvider: getHourlyCostBreakdown
        });
        res.json(data);
    } catch (err) {
        console.error('[Electricity v1] consumption/today error', err);
        res.status(500).json({ error: err.message });
    }
});

router.get('/consumption/month', async (req, res) => {
    try {
        const data = await getCompanyElectricityConsumptionMonth({
            yearMonth: req.query.yearMonth || undefined,
            locationsProvider: getLocations,
            monthDailyBreakdownProvider: getMonthlyDailyCostBreakdown
        });
        res.json(data);
    } catch (err) {
        console.error('[Electricity v1] consumption/month error', err);
        res.status(500).json({ error: err.message });
    }
});

export default router;
