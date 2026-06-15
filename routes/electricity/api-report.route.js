import express from 'express';

import { getAllLocationsSummary, getDetailedHistory } from '../../models/electricity/powermeter.model.js';
import { getEVNDetailedHistory } from '../../models/electricity/evn.model.js';
import { getEVNPeriodCostBreakdown } from '../../models/electricity/evn-kpi.model.js';
import { getMonthlySummary as getSolarMonthlySummary } from '../../models/solar/solar.model.js';

const router = express.Router();

router.get('/all_locations_summary', async (req, res) => {
    try {
        const requestedMonth = req.query.month ? parseInt(req.query.month) : null;
        const requestedYear = req.query.year ? parseInt(req.query.year) : null;
        const summary = await getAllLocationsSummary(requestedMonth, requestedYear);

        const now = new Date();
        const targetYear = requestedYear || now.getFullYear();
        const targetMonth = requestedMonth ? requestedMonth - 1 : now.getMonth();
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

        try {
            const solarYear = requestedYear || now.getFullYear();
            const solarMonth = requestedMonth || now.getMonth() + 1;
            const solarSummary = await getSolarMonthlySummary(solarYear, solarMonth);
            if (solarSummary) {
                const totalSolarKwh = Number(solarSummary.total_meter_kwh || 0);
                const totalSolarCost = Math.round(totalSolarKwh * 1657.5);
                summary.push({
                    location: 'Solar',
                    monthly_kwh: totalSolarKwh,
                    monthly_cost: totalSolarCost
                });
            }
        } catch (error) {
            console.warn(
                '[Report] failed to fetch solar monthly summary',
                error && error.message ? error.message : error
            );
        }

        const locationOrder = [
            'EVN',
            'Solar',
            'Workshop 1',
            'Workshop 2',
            'Workshop 3',
            'Workshop 4',
            'Circulation',
            'boiler',
            'dirty water',
            'Domitory'
        ];
        summary.sort((left, right) => {
            const leftIndex = locationOrder.indexOf(left.location);
            const rightIndex = locationOrder.indexOf(right.location);
            return (leftIndex === -1 ? 999 : leftIndex) - (rightIndex === -1 ? 999 : rightIndex);
        });

        res.json({ locations: summary });
    } catch (err) {
        console.error('[Report] all_locations_summary error:', err);
        res.status(500).json({ error: err.message });
    }
});

router.get('/detailed_history', async (req, res) => {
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

        res.json(await getDetailedHistory(filters));
    } catch (err) {
        console.error('[Report] detailed_history error:', err);
        res.status(500).json({ error: err.message });
    }
});

router.get('/evn_history', async (req, res) => {
    try {
        const filters = {
            dateFrom: req.query.dateFrom,
            dateTo: req.query.dateTo,
            timeFrom: req.query.timeFrom,
            timeTo: req.query.timeTo,
            page: parseInt(req.query.page) || 1,
            pageSize: parseInt(req.query.pageSize) || 50
        };

        res.json(await getEVNDetailedHistory(filters));
    } catch (err) {
        console.error('[Report] evn_history error:', err);
        res.status(500).json({ error: err.message });
    }
});

export default router;
