import express from 'express';

import { getAvailableParams, getLocations } from '../../models/water/flow.model.js';
import { getFlowHistoryData } from '../../services/water/flow.service.js';
import { isValidDateKey } from '../../utils/date-key.js';

const router = express.Router();

router.get('/locations', async (req, res) => {
    try {
        res.json({ locations: await getLocations() });
    } catch (error) {
        console.error('[water] flow locations error:', error.message);
        res.status(500).json({ error: 'Failed to fetch flow locations' });
    }
});

router.get('/parameters', (req, res) => {
    res.json({ params: getAvailableParams() });
});

router.get('/history', async (req, res) => {
    const { location, devices, param, from, to, granularity = 'hourly' } = req.query;
    const supportedParam = getAvailableParams().some(({ key }) => key === param);
    const supportedGranularity = ['raw', 'hourly'].includes(granularity);

    if (!param || !from || !to) {
        return res.status(400).json({ error: 'param, from and to are required' });
    }
    if (!isValidDateKey(from) || !isValidDateKey(to) || from > to) {
        return res.status(400).json({ error: 'from and to must be valid ordered YYYY-MM-DD dates' });
    }
    if (!supportedParam) {
        return res.status(400).json({ error: 'Unsupported flow parameter' });
    }
    if (!supportedGranularity) {
        return res.status(400).json({ error: 'Unsupported flow granularity' });
    }

    try {
        const data = await getFlowHistoryData(location, devices, param, from, to, granularity);
        res.json(data);
    } catch (error) {
        console.error('[water] flow history error:', error.message);
        res.status(500).json({ error: 'Failed to fetch flow history' });
    }
});

export default router;
