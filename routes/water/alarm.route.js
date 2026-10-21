import express from 'express';

import { getWaterAlarmHistory } from '../../models/water/alarm.model.js';

const router = express.Router();

router.get('/history', async (req, res) => {
    const { system_id: systemId, limit } = req.query;
    if (!systemId) {
        return res.status(400).json({ status: 'error', message: 'system_id is required' });
    }

    try {
        const data = await getWaterAlarmHistory(systemId, limit);
        res.json({ status: 'success', data });
    } catch (error) {
        console.error('[water] alarm history error:', error.message);
        res.status(500).json({ status: 'error', message: 'Database query failed' });
    }
});

export default router;
