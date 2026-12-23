import express from 'express';

import {
    getAvailableParams,
    getDevices,
    getLocations,
    queryHourly,
    queryRaw
} from '../../models/electricity/powermeter.model.js';
import { getEVNParams, queryEVNHourly, queryEVNRaw } from '../../models/electricity/evn.model.js';
import { todayInVietnam } from '../../utils/postgres.js';
import { isValidDateKey } from '../../utils/date-key.js';

const router = express.Router();
const EVN_LOCATION_ALIAS = 'EVN (Electricity Company)';

function resolveSource(value, location = '') {
    if (value === 'evn' || value === 'iot') return value;
    const normalizedLocation = String(location).trim().replace(/\s+/g, ' ').toLowerCase();
    return normalizedLocation === 'evn' || normalizedLocation === EVN_LOCATION_ALIAS.toLowerCase()
        ? 'evn'
        : 'iot';
}

function validateSource(value, res) {
    if (value !== undefined && !['evn', 'iot'].includes(value)) {
        res.status(400).json({ error: 'source must be evn or iot' });
        return false;
    }
    return true;
}

function sendHistory(res, series, resolution, requestedGranularity) {
    return res.json({
        series,
        resolution,
        ...(requestedGranularity ? { requestedGranularity } : {})
    });
}

router.get('/meters', async (req, res) => {
    try {
        const location = req.query.location || null;
        res.json({ devices: await getDevices(location) });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/meters/locations', async (req, res) => {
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

router.get('/meters/parameters', async (req, res) => {
    try {
        if (!validateSource(req.query.source, res)) return;
        const location = req.query.location || '';
        const params = resolveSource(req.query.source, location) === 'evn'
            ? await getEVNParams()
            : await getAvailableParams();
        res.json({ params });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/meters/history', async (req, res) => {
    try {
        if (!validateSource(req.query.source, res)) return;
        const meterId = req.query.pm_id || null;
        const meterLocation = req.query.pm_location || req.query.location || null;
        const parameter = req.query.param || 'power_total';
        let from = req.query.from;
        let to = req.query.to;

        if (!meterId && !meterLocation) {
            return res.status(400).json({ error: 'pm_id or pm_location is required' });
        }

        const today = todayInVietnam();
        from = from || to || today;
        to = to || from;
        if (!isValidDateKey(from) || !isValidDateKey(to)) {
            return res.status(400).json({ error: 'from and to must be valid YYYY-MM-DD dates' });
        }
        if (from > to) {
            return res.status(400).json({ error: 'from must be on or before to' });
        }

        const requestedGranularity = (req.query.granularity || req.query.interval || '')
            .toString()
            .toLowerCase();
        const wantsRaw =
            (requestedGranularity === 'raw' || requestedGranularity === '15' || requestedGranularity === '15m') &&
            parameter !== 'energy_kWh';

        if (resolveSource(req.query.source, meterLocation) === 'evn') {
            if (wantsRaw) {
                const rows = await queryEVNRaw(parameter, from, to);
                if (!rows || rows.length === 0) {
                    return sendHistory(
                        res,
                        await queryEVNHourly(parameter, from, to),
                        'hourly',
                        requestedGranularity
                    );
                }
                return sendHistory(res, rows, 'raw', requestedGranularity);
            }

            return sendHistory(
                res,
                await queryEVNHourly(parameter, from, to),
                'hourly',
                requestedGranularity
            );
        }

        if (wantsRaw) {
            const rows = await queryRaw(meterId, meterLocation, parameter, from, to);
            if (!rows || rows.length === 0) {
                return sendHistory(
                    res,
                    await queryHourly(meterId, meterLocation, parameter, from, to),
                    'hourly',
                    requestedGranularity
                );
            }
            return sendHistory(res, rows, 'raw', requestedGranularity);
        }

        return sendHistory(
            res,
            await queryHourly(meterId, meterLocation, parameter, from, to),
            'hourly',
            requestedGranularity
        );
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

export default router;
