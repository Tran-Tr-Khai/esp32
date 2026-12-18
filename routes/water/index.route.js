import express from 'express';

import { authenticate } from '../../middlewares/middleware.js';
import alarmRoute from './alarm.route.js';
import flowRoute from './flow.route.js';
import reportRoute from './report.route.js';

const router = express.Router();
const ALARM_PAGES = Object.freeze({
    WS2100: Object.freeze({
        systemId: 'WS2100',
        image: '/img/photos/water-2100.svg',
        imageAlt: 'Water System Schematic 2100',
        extraStylesheet: null
    }),
    WS2700: Object.freeze({
        systemId: 'WS2700',
        image: '/img/photos/water-2700.svg',
        imageAlt: 'Water System Schematic 2700',
        extraStylesheet: '/css/features/water/water-alarm2700.css'
    })
});

function renderAlarmPage(res, systemId) {
    res.render('water/alarm.hbs', {
        waterAlarm: ALARM_PAGES[systemId],
        waterAlarmTab: systemId === 'WS2100' ? '2100' : '2700',
        waterAlarmPage: true,
        waterSectionActive: true
    });
}

router.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api/')) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
    }
    next();
});

router.get('/', authenticate, (req, res) => {
    res.render('water/index.hbs', { waterSectionActive: true, waterDiagramPage: true });
});

router.get('/report', authenticate, (req, res) => {
    res.render('water/water-report.hbs', {
        waterSectionActive: true,
        waterDiagramPage: true
    });
});

router.get('/alarm', authenticate, (req, res) => {
    renderAlarmPage(res, 'WS2100');
});

router.get('/alarm2100', authenticate, (req, res) => {
    renderAlarmPage(res, 'WS2100');
});

router.get('/alarm2700', authenticate, (req, res) => {
    renderAlarmPage(res, 'WS2700');
});

router.use('/api', authenticate);
router.use('/api/flow', flowRoute);
router.use('/api/alarm', alarmRoute);
router.use('/api/reports', reportRoute);

export default router;
