import express from 'express';

import { authenticate, authorize } from '../../middlewares/middleware.js';
import kpiRoute from './kpi.route.js';
import dataRoute from './data.route.js';
import { validateSolarQuery } from './validation.js';

const router = express.Router();

router.use(authenticate, authorize(['ADMIN', 'SYSADMIN']));

router.get('/', (req, res) => {
    res.locals.pageTitle = 'Solar Dashboard';
    res.render('solar/index', { solarPage: true });
});

router.use('/api', validateSolarQuery);
router.use('/api/kpis', kpiRoute);
router.use('/api', dataRoute);

export default router;
