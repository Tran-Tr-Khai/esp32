import express from 'express';
import axios from 'axios';

import { getWaterAlarmHistory } from '../../models/water/water-alarm.model.js';

const router = express.Router();

const PYTHON_API_URL = process.env.PYTHON_API_URL;

router.get('/status', async (req, res) => {
    try {
        const response = await axios.get(`${PYTHON_API_URL}/wateralarm/status`, { timeout: 5000 });
        res.json(response.data);
    } catch (err) {
        console.error('[water] wateralarm/status proxy error:', err.message);
        res.status(502).json({ status: 'error', message: 'Upstream service unavailable' });
    }
});

router.get('/history', async (req, res) => {
    const { system_id, limit } = req.query;
    if (!system_id) return res.status(400).json({ status: 'error', message: 'system_id required' });

    try {
        const rows = await getWaterAlarmHistory(system_id, parseInt(limit, 10) || 10);
        res.json({ status: 'success', data: rows });
    } catch (err) {
        console.error('[water] wateralarm/history DB error:', err.message);
        res.status(500).json({ status: 'error', message: 'Database query failed' });
    }
});

export default router;
