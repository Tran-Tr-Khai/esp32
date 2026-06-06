import express from 'express';

import { authenticate, authorize } from '../../middlewares/middleware.js';

const router = express.Router();

router.use(authenticate, authorize(['ADMIN', 'SYSADMIN']));

router.get('/', (req, res) => {
    res.locals.pageTitle = 'Solar Dashboard';
    res.render('solar/index');
});

export default router;
