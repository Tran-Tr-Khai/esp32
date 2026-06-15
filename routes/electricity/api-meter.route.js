import express from 'express';

import {
    getAvailableParams,
    getDevices,
    getLocations,
    queryHourly,
    queryRaw
} from '../../models/electricity/powermeter.model.js';
import { getEVNParams, queryEVNHourly, queryEVNRaw } from '../../models/electricity/evn.model.js';

const router = express.Router();

router.get('/pm_locations', async (req, res) => {
    try {
        const locations = await getLocations();
        const evnLocation = 'EVN (Electricity Company)';
        if (!locations.includes(evnLocation)) {
            locations.push(evnLocation);
        }
        res.json({ locations });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/pm_devices', async (req, res) => {
    try {
        const location = req.query.location || null;
        res.json({ devices: await getDevices(location) });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/pm_params', async (req, res) => {
    try {
        const location = req.query.location || '';
        const params = location.includes('EVN') ? await getEVNParams() : await getAvailableParams();
        res.json({ params });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/history', async (req, res) => {
    try {
        const meterId = req.query.pm_id || null;
        const meterLocation = req.query.pm_location || req.query.location || null;
        const parameter = req.query.param || 'power_total';
        let from = req.query.from;
        let to = req.query.to;

        if (!meterId && !meterLocation) {
            return res.status(400).json({ error: 'pm_id or pm_location is required' });
        }

        const today = new Date().toISOString().slice(0, 10);
        from = from || today;
        to = to || today;

        const granularity = (req.query.granularity || req.query.interval || '')
            .toString()
            .toLowerCase();
        const wantsRaw =
            (granularity === 'raw' || granularity === '15' || granularity === '15m') &&
            parameter !== 'energy_kWh';

        if (meterLocation && meterLocation.includes('EVN')) {
            if (wantsRaw) {
                const rows = await queryEVNRaw(parameter, from, to);
                if (!rows || rows.length === 0) {
                    return res.json({ series: await queryEVNHourly(parameter, from, to) });
                }
                return res.json({ series: rows });
            }

            return res.json({ series: await queryEVNHourly(parameter, from, to) });
        }

        const fromDate = `${from} 00:00:00`;
        const toDate = `${to} 23:59:59`;
        if (wantsRaw) {
            const rows = await queryRaw(meterId, meterLocation, parameter, fromDate, toDate);
            if (!rows || rows.length === 0) {
                return res.json({
                    series: await queryHourly(meterId, meterLocation, parameter, fromDate, toDate)
                });
            }
            return res.json({ series: rows });
        }

        res.json({
            series: await queryHourly(meterId, meterLocation, parameter, fromDate, toDate)
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

export default router;
