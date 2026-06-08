import express from 'express';

import {
    getCostSummary,
    getDailyCostBreakdown,
    getHourlyCostBreakdown,
    getMonthlyDailyCostBreakdown,
    getPeriodCostBreakdown
} from '../../models/pm_kpi.model.js';
import {
    getEVNCostSummary,
    getEVNDailyCostBreakdown,
    getEVNHourlyCostBreakdown,
    getEVNMonthlyDailyCostBreakdown,
    getEVNPeriodCostBreakdown
} from '../../models/evn_kpi.model.js';

const router = express.Router();

router.get('/cost_summary', async (req, res) => {
    try {
        const location = req.query.location;
        if (!location) return res.status(400).json({ error: 'location is required' });

        const today = new Date();
        const toDate = req.query.date || req.query.to || today.toISOString().slice(0, 10);
        const fromDate =
            req.query.from ||
            new Date(today.getFullYear(), today.getMonth(), 1).toISOString().slice(0, 10);
        const excludeDates = req.query.exclude ? req.query.exclude.split(',') : [];

        const summary = location.includes('EVN')
            ? await getEVNCostSummary(fromDate, toDate, excludeDates)
            : await getCostSummary(location, fromDate, toDate, excludeDates);
        res.json(summary);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/daily_breakdown', async (req, res) => {
    try {
        const location = req.query.location;
        if (!location) return res.status(400).json({ error: 'location is required' });

        const targetDate = req.query.date || new Date().toISOString().slice(0, 10);
        const breakdown = location.includes('EVN')
            ? await getEVNDailyCostBreakdown(targetDate)
            : await getDailyCostBreakdown(location, targetDate);

        console.log('[KPI] daily_breakdown', {
            location,
            targetDate,
            rows: breakdown ? breakdown.length : 0
        });
        res.json({ breakdown });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/period_breakdown', async (req, res) => {
    try {
        const location = req.query.location;
        if (!location) return res.status(400).json({ error: 'location is required' });

        const today = new Date();
        const toDate = req.query.to || today.toISOString().slice(0, 10);
        const fromDate =
            req.query.from ||
            new Date(today.getFullYear(), today.getMonth(), 1).toISOString().slice(0, 10);
        const excludeDates = req.query.exclude ? req.query.exclude.split(',') : [];

        const breakdown = location.includes('EVN')
            ? await getEVNPeriodCostBreakdown(fromDate, toDate, excludeDates)
            : await getPeriodCostBreakdown(location, fromDate, toDate, excludeDates);

        console.log('[KPI] period_breakdown', {
            location,
            fromDate,
            toDate,
            excludeDates,
            rows: breakdown ? breakdown.length : 0
        });
        res.json({ breakdown });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/hourly_breakdown', async (req, res) => {
    try {
        const location = req.query.location;
        if (!location) return res.status(400).json({ error: 'location is required' });

        const targetDate = req.query.date || new Date().toISOString().slice(0, 10);
        const compareDate = req.query.compareDate || null;
        const breakdown = location.includes('EVN')
            ? await getEVNHourlyCostBreakdown(targetDate, compareDate)
            : await getHourlyCostBreakdown(location, targetDate, compareDate);

        console.log('[KPI] hourly_breakdown', {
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

router.get('/monthly_daily_breakdown', async (req, res) => {
    try {
        const location = req.query.location;
        if (!location) return res.status(400).json({ error: 'location is required' });

        const today = new Date();
        const yearMonth =
            req.query.yearMonth ||
            `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
        const breakdown = location.includes('EVN')
            ? await getEVNMonthlyDailyCostBreakdown(yearMonth)
            : await getMonthlyDailyCostBreakdown(location, yearMonth);

        console.log('[KPI] monthly_daily_breakdown', {
            location,
            yearMonth,
            rows: breakdown.length
        });
        res.json({ breakdown });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/yearly_cost_history', async (req, res) => {
    try {
        const location = req.query.location;
        if (!location) return res.status(400).json({ error: 'location is required' });

        const requestedYear = parseInt(req.query.year) || new Date().getFullYear();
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
        console.error('[KPI] yearly_cost_history error', err);
        res.status(500).json({ error: err.message });
    }
});

export default router;
