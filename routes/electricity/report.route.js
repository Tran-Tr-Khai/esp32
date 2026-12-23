import express from 'express';

import { getDetailedHistory } from '../../models/electricity/powermeter.model.js';
import { getEVNDetailedHistory } from '../../models/electricity/evn.model.js';
import { getElectricityReportLocationsSummary } from '../../services/electricity/report.service.js';

const router = express.Router();

router.get('/locations-summary', async (req, res) => {
    const requestedMonth = req.query.month ? Number.parseInt(req.query.month, 10) : null;
    const requestedYear = req.query.year ? Number.parseInt(req.query.year, 10) : null;
    if ((req.query.month && (!/^\d{1,2}$/.test(req.query.month) || requestedMonth < 1 || requestedMonth > 12))
        || (req.query.year && (!/^\d{4}$/.test(req.query.year) || requestedYear < 2000 || requestedYear > 2100))) {
        return res.status(400).json({ error: 'month and year must be valid' });
    }
    try {
        res.json(await getElectricityReportLocationsSummary(requestedMonth, requestedYear));
    } catch (err) {
        console.error('[Report] all_locations_summary error:', err);
        res.status(500).json({ error: err.message });
    }
});

router.get('/meter-history', async (req, res) => {
    try {
        const filters = {
            dateFrom: req.query.dateFrom,
            dateTo: req.query.dateTo,
            timeFrom: req.query.timeFrom,
            timeTo: req.query.timeTo,
            location: req.query.location || null,
            name: req.query.name || null,
            page: Number.parseInt(req.query.page, 10) || 1,
            pageSize: Number.parseInt(req.query.pageSize, 10) || 50
        };
        res.json(await getDetailedHistory(filters));
    } catch (err) {
        console.error('[Report] detailed_history error:', err);
        res.status(500).json({ error: err.message });
    }
});

router.get('/evn-history', async (req, res) => {
    try {
        const filters = {
            dateFrom: req.query.dateFrom,
            dateTo: req.query.dateTo,
            timeFrom: req.query.timeFrom,
            timeTo: req.query.timeTo,
            page: Number.parseInt(req.query.page, 10) || 1,
            pageSize: Number.parseInt(req.query.pageSize, 10) || 50
        };
        res.json(await getEVNDetailedHistory(filters));
    } catch (err) {
        console.error('[Report] evn_history error:', err);
        res.status(500).json({ error: err.message });
    }
});

export default router;
