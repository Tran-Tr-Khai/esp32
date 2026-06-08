import express from 'express';
import cors from 'cors';

import { authenticate } from '../../middlewares/middleware.js';
import alarmApiRoute from './alarm-api.route.js';
import meterApiRoute from './meter-api.route.js';
import pageRoute from './page.route.js';
import realtimeRoute from './realtime.route.js';
import reportApiRoute from './report-api.route.js';

const router = express.Router();

router.use(
    cors({
        origin: '*',
        credentials: true,
    }),
);

router.use((req, res, next) => {
    if (req.method === 'GET') {
        const isApiRequest = req.path.startsWith('/api/');
        if (!isApiRequest) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
        }
    }
    next();
});

router.use('/', realtimeRoute);
router.use('/', pageRoute);

router.use('/api', authenticate);
router.use('/api/wateralarm', alarmApiRoute);
router.use('/api', meterApiRoute);
router.use('/api/report', reportApiRoute);

export default router;
