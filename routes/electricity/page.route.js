import express from 'express';

import { authenticate } from '../../middlewares/middleware.js';

const router = express.Router();

function disableCache(req, res, next) {
    res.setHeader('Cache-Control', 'no-store');
    next();
}

router.get('/', disableCache, authenticate, (req, res) => {
    res.render('electricity/index');
});

router.get('/kpi', disableCache, authenticate, (req, res) => {
    res.render('electricity/kpi-cost');
});

router.get('/report', disableCache, authenticate, (req, res) => {
    res.render('electricity/report');
});

export default router;
