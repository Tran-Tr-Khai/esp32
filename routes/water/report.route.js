import express from 'express';

import {
    getAllLocationsSummary,
    getDailyVolumeByLocation,
    getMonthDateRange,
    getMonthlyVolumeByLocation,
    getYearlyLocationsSummary
} from '../../services/water/report.service.js';
import { isValidDateKey } from '../../utils/date-key.js';

const router = express.Router();

function parseLocations(value) {
    return String(value || '')
        .split(',')
        .map((location) => location.trim())
        .filter(Boolean);
}

function validYear(value) {
    const year = Number(value);
    return /^\d{4}$/.test(String(value)) && Number.isInteger(year) && year >= 2000 && year <= 2100;
}

function validMonth(value) {
    const month = Number(value);
    return /^\d{1,2}$/.test(String(value)) && Number.isInteger(month) && month >= 1 && month <= 12;
}

router.get('/locations-summary', async (req, res) => {
    if ((req.query.month && !validMonth(req.query.month)) || (req.query.year && !validYear(req.query.year))) {
        return res.status(400).json({ error: 'month and year must be valid' });
    }
    try {
        const locations = await getAllLocationsSummary(req.query.month, req.query.year);
        res.json({ locations });
    } catch (error) {
        console.error('[water] report locations summary error:', error.message);
        res.status(500).json({ error: 'Failed to fetch locations summary' });
    }
});

router.get('/yearly-summary', async (req, res) => {
    if (req.query.year && !validYear(req.query.year)) {
        return res.status(400).json({ error: 'year must be between 2000 and 2100' });
    }
    try {
        const locations = await getYearlyLocationsSummary(req.query.year);
        res.json({ locations });
    } catch (error) {
        console.error('[water] report yearly summary error:', error.message);
        res.status(500).json({ error: 'Failed to fetch yearly summary' });
    }
});

router.get('/daily-volume', async (req, res) => {
    if (Boolean(req.query.from) !== Boolean(req.query.to)) {
        return res.status(400).json({ error: 'from and to must be provided together' });
    }
    if (req.query.from && (!isValidDateKey(req.query.from) || !isValidDateKey(req.query.to) || req.query.from > req.query.to)) {
        return res.status(400).json({ error: 'from and to must be valid ordered YYYY-MM-DD dates' });
    }
    if (!req.query.from && ((req.query.month && !validMonth(req.query.month))
        || (req.query.year && !validYear(req.query.year)))) {
        return res.status(400).json({ error: 'month and year must be valid' });
    }
    try {
        const locations = parseLocations(req.query.locations);
        const range =
            req.query.from && req.query.to
                ? { fromDate: req.query.from, toDate: req.query.to }
                : getMonthDateRange(req.query.month, req.query.year);
        const data = await getDailyVolumeByLocation(locations, range.fromDate, range.toDate);
        res.json({ data });
    } catch (error) {
        console.error('[water] report daily volume error:', error.message);
        res.status(500).json({ error: 'Failed to fetch daily volume' });
    }
});

router.get('/monthly-volume', async (req, res) => {
    if (req.query.year && !validYear(req.query.year)) {
        return res.status(400).json({ error: 'year must be between 2000 and 2100' });
    }
    const locations = parseLocations(req.query.locations);

    try {
        const data = await getMonthlyVolumeByLocation(locations, req.query.year);
        res.json({ data });
    } catch (error) {
        console.error('[water] report monthly volume error:', error.message);
        res.status(500).json({ error: 'Failed to fetch monthly volume' });
    }
});

export default router;
