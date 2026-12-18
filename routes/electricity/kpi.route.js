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
import { isValidDateKey } from '../../utils/date-key.js';

const router = express.Router();

function isValidYearMonth(value) {
    const match = String(value || '').match(/^(\d{4})-(0[1-9]|1[0-2])$/);
    const year = Number(match?.[1]);
    return Boolean(match) && year >= 2000 && year <= 2100;
}

router.get('/cost-summary', async (req, res) => {
    try {
        const location = req.query.location;
        if (!location) return res.status(400).json({ error: 'location is required' });

        const today = todayInVietnam();
        const toDate = req.query.date || req.query.to || today;
        const fromDate = req.query.from || `${toDate.slice(0, 7)}-01`;
        if (!isValidDateKey(fromDate) || !isValidDateKey(toDate)) {
            return res.status(400).json({ error: 'from and to must be valid YYYY-MM-DD dates' });
        }
        if (fromDate > toDate) {
            return res.status(400).json({ error: 'from must be on or before to' });
        }
        const excludeDates = req.query.exclude ? req.query.exclude.split(',').map((date) => date.trim()) : [];
        if (excludeDates.some((date) => !isValidDateKey(date))) {
            return res.status(400).json({ error: 'exclude must contain valid YYYY-MM-DD dates' });
        }

        const summary = location.includes('EVN')
            ? await getEVNCostSummary(fromDate, toDate, excludeDates)
            : await getCostSummary(location, fromDate, toDate, excludeDates);
        res.json(summary);
    } catch (err) {
        console.error('[KPI] cost-summary error', err);
        res.status(500).json({ error: 'Failed to load cost summary' });
    }
});

router.get('/hourly-breakdown', async (req, res) => {
    try {
        const location = req.query.location;
        if (!location) return res.status(400).json({ error: 'location is required' });

        const targetDate = req.query.date || todayInVietnam();
        const compareDate = req.query.compareDate || null;
        if (!isValidDateKey(targetDate) || (compareDate && !isValidDateKey(compareDate))) {
            return res.status(400).json({ error: 'date and compareDate must be valid YYYY-MM-DD dates' });
        }
        const breakdown = location.includes('EVN')
            ? await getEVNHourlyCostBreakdown(targetDate, compareDate)
            : await getHourlyCostBreakdown(location, targetDate, compareDate);
        res.json(breakdown);
    } catch (err) {
        console.error('[KPI] hourly-breakdown error', err);
        res.status(500).json({ error: 'Failed to load hourly breakdown' });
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
        if (!isValidYearMonth(yearMonth)) {
            return res.status(400).json({ error: 'yearMonth must be valid YYYY-MM' });
        }
        const breakdown = location.includes('EVN')
            ? await getEVNMonthlyDailyCostBreakdown(yearMonth)
            : await getMonthlyDailyCostBreakdown(location, yearMonth);

        res.json({ breakdown });
    } catch (err) {
        console.error('[KPI] monthly-breakdown error', err);
        res.status(500).json({ error: 'Failed to load monthly breakdown' });
    }
});

router.get('/yearly-cost', async (req, res) => {
    try {
        const location = req.query.location;
        if (!location) return res.status(400).json({ error: 'location is required' });

        const currentCalendarYear = Number(todayInVietnam().slice(0, 4));
        const requestedYear = req.query.year == null || req.query.year === ''
            ? currentCalendarYear
            : Number(req.query.year);
        if (!Number.isInteger(requestedYear) || requestedYear < 2000 || requestedYear > 2100) {
            return res.status(400).json({ error: 'year must be an integer between 2000 and 2100' });
        }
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
                    hasData: Array.isArray(rows) && rows.length > 0,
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
        res.status(500).json({ error: 'Failed to load yearly cost data' });
    }
});

export default router;
