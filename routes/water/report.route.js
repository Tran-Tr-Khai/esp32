import express from 'express';

import {
    getAllLocationsSummary,
    getDailyVolumeByLocation,
    getMonthDateRange,
    getMonthlyVolumeByLocation,
    getYearlyLocationsSummary
} from '../../models/water/report.model.js';

const router = express.Router();

function parseLocations(value) {
    return String(value || '')
        .split(',')
        .map((location) => location.trim())
        .filter(Boolean);
}

router.get('/locations-summary', async (req, res) => {
    try {
        const locations = await getAllLocationsSummary(req.query.month, req.query.year);
        res.json({ locations });
    } catch (error) {
        console.error('[water] report locations summary error:', error.message);
        res.status(500).json({ error: 'Failed to fetch locations summary' });
    }
});

router.get('/yearly-summary', async (req, res) => {
    try {
        const locations = await getYearlyLocationsSummary(req.query.year);
        res.json({ locations });
    } catch (error) {
        console.error('[water] report yearly summary error:', error.message);
        res.status(500).json({ error: 'Failed to fetch yearly summary' });
    }
});

router.get('/daily-volume', async (req, res) => {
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
