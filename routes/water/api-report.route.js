import express from 'express';

import {
    getAllLocationsSummary as getWaterAllLocationsSummary,
    getDailyVolumeByLocation as getWaterDailyVolumeByLocation,
    getMonthlyVolumeByLocation as getWaterMonthlyVolumeByLocation,
    getYearlyLocationsSummary as getWaterYearlyLocationsSummary,
} from '../../models/water/water-report.model.js';
import { getLocations as getWaterLocations } from '../../models/water/water-meter.model.js';

const router = express.Router();

router.get('/all_locations_summary', async (req, res) => {
    try {
        let month = parseInt(req.query.month);
        let year = parseInt(req.query.year);

        const today = new Date();
        if (!month || Number.isNaN(month) || month < 1 || month > 12) {
            month = today.getMonth() + 1;
        }
        if (!year || Number.isNaN(year)) {
            year = today.getFullYear();
        }

        const summary = await getWaterAllLocationsSummary(month, year);
        res.json({ locations: summary });
    } catch (err) {
        console.error('[Report] all_locations_summary error:', err);
        res.status(500).json({ error: err.message });
    }
});

router.get('/yearly_summary', async (req, res) => {
    try {
        const year = parseInt(req.query.year) || new Date().getFullYear();
        const data = await getWaterYearlyLocationsSummary(year);
        res.json({ locations: data });
    } catch (err) {
        console.error('[Report] yearly_summary error:', err);
        res.status(500).json({ error: err.message });
    }
});

router.get('/locations', async (req, res) => {
    try {
        const locations = await getWaterLocations();
        res.json({ locations });
    } catch (err) {
        console.error('[Report] locations error:', err);
        res.status(500).json({ error: err.message });
    }
});

router.get('/daily_volume', async (req, res) => {
    try {
        const locations = req.query.locations ? req.query.locations.split(',') : [];

        let month = parseInt(req.query.month);
        let year = parseInt(req.query.year);

        const today = new Date();
        if (!month || Number.isNaN(month) || month < 1 || month > 12) {
            month = today.getMonth() + 1;
        }
        if (!year || Number.isNaN(year)) {
            year = today.getFullYear();
        }

        const startDate = `${year}-${month.toString().padStart(2, '0')}-01`;
        const lastDay = new Date(year, month, 0).getDate();
        const endDate = `${year}-${month.toString().padStart(2, '0')}-${lastDay.toString().padStart(2, '0')}`;

        const data = await getWaterDailyVolumeByLocation(locations, startDate, endDate);
        res.json({ data });
    } catch (err) {
        console.error('[Report] daily_volume error:', err);
        res.status(500).json({ error: err.message });
    }
});

router.get('/monthly_volume', async (req, res) => {
    try {
        const locations = req.query.locations ? req.query.locations.split(',') : [];
        const year = parseInt(req.query.year) || new Date().getFullYear();

        const data = await getWaterMonthlyVolumeByLocation(locations, year);
        res.json({ data });
    } catch (err) {
        console.error('[Report] monthly_volume error:', err);
        res.status(500).json({ error: err.message });
    }
});

export default router;
