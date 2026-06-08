import express from 'express';

import { getLatest5MinPower } from '../../models/solar.model.js';
import { getSolarLatestPower } from '../../models/solar/solar-latest-power.service.js';
import { createDeprecatedApiMiddleware } from '../../utils/deprecation-log.js';

const router = express.Router();

router.use(
    '/solar-latest-power',
    createDeprecatedApiMiddleware({
        legacyPath: '/powermeter/api/solar-latest-power',
        canonicalPath: '/api/solar/latest-power',
    }),
);

router.get('/solar-latest-power', async (req, res) => {
    try {
        res.json(
            await getSolarLatestPower({
                latestPowerProvider: getLatest5MinPower
            })
        );
    } catch (err) {
        console.error('API /powermeter/api/solar-latest-power error', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

export default router;
