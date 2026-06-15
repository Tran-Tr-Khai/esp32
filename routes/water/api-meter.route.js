import express from 'express';

import {
    getAvailableParams as getWaterAvailableParams,
    getDevices as getWaterDevices,
    getHistoryData as getWaterHistoryData,
    getLocations as getWaterLocations,
} from '../../models/water/water-meter.model.js';

const router = express.Router();

router.get('/fm_location', async (req, res) => {
    try {
        const list = await getWaterLocations();
        res.json({ locations: list });
    } catch (err) {
        console.error('error details:', err);
        res.status(500).json({ error: 'Failed to fetch Locations' });
    }
});

router.get('/params', async (req, res) => {
    try {
        const location = req.query.location || null;
        const params = await getWaterAvailableParams(location);
        res.json({ params });
    } catch (err) {
        console.error('error details:', err);
        res.status(500).json({ error: 'Failed to fetch Available Parameters' });
    }
});

router.get('/history', async (req, res) => {
    try {
        const { location, id, devices, device, param, from, to, granularity } = req.query;

        if (!param || !from || !to) {
            return res.status(400).json({ error: 'Missing required parameters' });
        }

        let deviceSelector = devices || id || device || null;

        if (!deviceSelector && location) {
            try {
                const list = await getWaterDevices(location);
                const wtList = (list || []).filter((d) =>
                    typeof d === 'string' ? d.toUpperCase().startsWith('WT') : (d.id || '').toUpperCase().startsWith('WT'),
                );
                if (wtList.length > 0) {
                    deviceSelector = wtList.join(',');
                } else if (list && list.length > 0) {
                    deviceSelector = list.map((d) => (typeof d === 'string' ? d : d.id || d)).join(',');
                }
            } catch (e) {
                console.error('Failed to auto-select WT devices:', e);
            }
        }

        const result = await getWaterHistoryData(location, deviceSelector, param, from, to, granularity);
        res.json(result);
    } catch (err) {
        console.error('Error fetching history:', err);
        res.status(500).json({ error: 'Failed to fetch history data' });
    }
});

export default router;
