import express from 'express';
import axios from 'axios';
import cors from 'cors';
import dotenv from 'dotenv';

import { authenticate } from '../../middlewares/middleware.js';
import { getWaterMeterStatuses } from '../../models/water/water-meter.model.js';
import { createWaterRealtimeService } from '../../models/water/water-realtime.service.js';
import alarmApiRoute from './api-alarm.route.js';
import meterApiRoute from './api-meter.route.js';
import { createWaterRealtimeRoute } from './realtime.route.js';
import reportApiRoute from './api-report.route.js';

dotenv.config();

const router = express.Router();

const PYTHON_API_URL = process.env.PYTHON_API_URL || 'http://localhost:5001';
const POLL_INTERVAL_MS = parseInt(process.env.POLL_INTERVAL_MS || '2000', 10);

export const waterRealtimeService = createWaterRealtimeService({
    configProvider: async () => {
        console.log(`Fetching config from Python (${PYTHON_API_URL})...`);
        const response = await axios.get(`${PYTHON_API_URL}/flowmeter_config`, { timeout: 5000 });
        return response.data && response.data.flowmeter_config;
    },
    dataProvider: async () => {
        const response = await axios.get(`${PYTHON_API_URL}/flowmeter_data`, { timeout: 5000 });
        return response.data && response.data.flowmeter_states;
    },
    statusProvider: getWaterMeterStatuses,
    intervalMs: POLL_INTERVAL_MS,
});
const realtimeRoute = createWaterRealtimeRoute({ realtimeService: waterRealtimeService });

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

router.get('/', authenticate, (req, res) => {
    try {
        res.render('water/index.hbs');
    } catch (e) {
        console.error('Render water view error', e);
        res.status(500).send('Internal Server Error');
    }
});

router.get('/report', authenticate, (req, res) => {
    res.render('water/water-report.hbs');
});

router.get('/alarm', authenticate, (req, res) => {
    try {
        res.render('water/alarm2100.hbs');
    } catch (e) {
        console.error('Render alarm2100 view error', e);
        res.status(500).send('Internal Server Error');
    }
});

router.get('/alarm2100', authenticate, (req, res) => {
    try {
        res.render('water/alarm2100.hbs');
    } catch (e) {
        console.error('Render alarm2100 view error', e);
        res.status(500).send('Internal Server Error');
    }
});

router.get('/alarm2700', authenticate, (req, res) => {
    try {
        res.render('water/alarm2700.hbs');
    } catch (e) {
        console.error('Render alarm2700 view error', e);
        res.status(500).send('Internal Server Error');
    }
});

router.use('/api', authenticate);
router.use('/api/wateralarm', alarmApiRoute);
router.use('/api', meterApiRoute);
router.use('/api/report', reportApiRoute);

export default router;
