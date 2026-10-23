import express from 'express';

import { 
    getCostSummary, 
    getHourlyCostBreakdown, 
    getMonthlyDailyCostBreakdown 
} from '../../models/electricity/powermeter-kpi.model.js';

import {
    getEVNCostSummary,
    getEVNHourlyCostBreakdown,
    getEVNMonthlyDailyCostBreakdown
} from '../../models/electricity/evn-kpi.model.js';
import { todayInVietnam } from '../../utils/postgres.js';

const router = express.Router();

router.get('/cost-summary', async (req, res) => {
    try {
        const location = req.query.location;
        if (!location) return res.status(400).json({ error: 'location is required' });

        const today = todayInVietnam();
        const toDate = req.query.date || req.query.to || today;
        const fromDate =
            req.query.from ||
            `${today.slice(0, 7)}-01`;
        const excludeDates = req.query.exclude ? req.query.exclude.split(',') : [];

        const summary = location.includes('EVN')
            ? await getEVNCostSummary(fromDate, toDate, excludeDates)
            : await getCostSummary(location, fromDate, toDate, excludeDates);
        res.json(summary);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/hourly-breakdown', async (req, res) => {
    try {
        const location = req.query.location;
        if (!location) return res.status(400).json({ error: 'location is required' });

        const targetDate = req.query.date || todayInVietnam();
        const compareDate = req.query.compareDate || null;
        const breakdown = location.includes('EVN')
            ? await getEVNHourlyCostBreakdown(targetDate, compareDate)
            : await getHourlyCostBreakdown(location, targetDate, compareDate);

        console.log('[KPI] hourly-breakdown', {
            location,
            targetDate,
            compareDate,
            currentRows: breakdown.current.length,
            compareRows: breakdown.compare.length
        });
        res.json(breakdown);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/monthly-breakdown', async (req, res) => {
    try {
        const location = req.query.location;
        if (!location) return res.status(400).json({ error: 'location is required' });

        const today = todayInVietnam();
        const yearMonth =
            req.query.yearMonth ||
            today.slice(0, 7);
        const breakdown = location.includes('EVN')
            ? await getEVNMonthlyDailyCostBreakdown(yearMonth)
            : await getMonthlyDailyCostBreakdown(location, yearMonth);

        console.log('[KPI] monthly-breakdown', {
            location,
            yearMonth,
            rows: breakdown.length
        });
        res.json({ breakdown });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/yearly-cost', async (req, res) => {
    try {
        const location = req.query.location;
        if (!location) return res.status(400).json({ error: 'location is required' });

        const requestedYear = parseInt(req.query.year, 10) || Number(todayInVietnam().slice(0, 4));
        const previousYear = requestedYear - 1;

        const monthlySumForYear = async (year) => {
            const output = [];
            for (let month = 1; month <= 12; month++) {
                const yearMonth = `${year}-${String(month).padStart(2, '0')}`;
                const rows = location.includes('EVN')
                    ? await getEVNMonthlyDailyCostBreakdown(yearMonth)
                    : await getMonthlyDailyCostBreakdown(location, yearMonth);
                const cost = (rows || []).reduce((sum, row) => sum + (row.cost || 0), 0);
                const kwh = (rows || []).reduce((sum, row) => sum + (row.kwh || 0), 0);
                output.push({
                    month,
                    cost: Math.round(cost),
                    kwh: Math.round(kwh * 10) / 10
                });
            }
            return output;
        };

        const [lastYear, currentYear] = await Promise.all([
            monthlySumForYear(previousYear),
            monthlySumForYear(requestedYear)
        ]);

        res.json({
            lastYear,
            currentYear,
            lastYearLabel: previousYear.toString(),
            currentYearLabel: requestedYear.toString()
        });
    } catch (err) {
        console.error('[KPI] yearly-cost error', err);
        res.status(500).json({ error: err.message });
    }
});

export default router;
