import express from 'express';

import { authenticate } from '../../middlewares/middleware.js';

const router = express.Router();

router.get('/', authenticate, (req, res) => {
    try {
        res.render('water/index.hbs');
    } catch (e) {
        console.error('Render water view error', e);
        res.status(500).send('Internal Server Error');
    }
});

router.get('/report', authenticate, (req, res) => {
    res.render('water/flowmeter-report');
});

router.get('/alarm', authenticate, (req, res) => {
    try {
        res.render('water/wateralarm.hbs');
    } catch (e) {
        console.error('Render wateralarm view error', e);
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

export default router;
