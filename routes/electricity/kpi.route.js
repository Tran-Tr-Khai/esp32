import express from 'express';

import {
    getLocationCostSummary,
    getLocationHourlyBreakdown,
    getLocationMonthlyBreakdown,
    getLocationYearlyCost
} from '../../services/electricity/kpi.service.js';
import { todayInVietnam } from '../../utils/postgres.js';
import { isValidDateKey } from '../../utils/date-key.js';

const router = express.Router();

router.use((req, res, next) => {
    if (req.query.source && !['evn', 'iot'].includes(req.query.source)) {
        return res.status(400).json({ error: 'source must be evn or iot' });
    }
    next();
});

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

        const summary = await getLocationCostSummary(
            location,
            fromDate,
            toDate,
            excludeDates,
            req.query.source || null
        );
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
        const breakdown = await getLocationHourlyBreakdown(
            location,
            targetDate,
            compareDate,
            [],
            req.query.source || null
        );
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
        const breakdown = await getLocationMonthlyBreakdown(
            location,
            yearMonth,
            [],
            req.query.source || null
        );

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
        res.json(await getLocationYearlyCost(location, requestedYear, req.query.source || null));
    } catch (err) {
        console.error('[KPI] yearly-cost error', err);
        res.status(500).json({ error: 'Failed to load yearly cost data' });
    }
});

export default router;
