import express from 'express';
import { authenticate, authorize } from '../../middlewares/middleware.js';
import { getMaintenanceDashboardData } from '../../services/erpmro/database-data-source.js';
import { buildFleetDashboard } from '../../services/erpmro/fleet-dashboard-view.js';
import repairHistoryRouter from './repair-history.route.js';
import machineRouter from './machine.route.js';
import partsRouter from './parts.route.js';
import documentsRouter from './documents.route.js';
import maintenancePlanRouter from './maintenance-plan.route.js';
import workOrderRouter from './work-order.route.js';

const router = express.Router();
router.use(authenticate, authorize(['ADMIN', 'USER1', 'SYSADMIN']));

router.get('/', async (req, res, next) => {
    try {
        const data = await getMaintenanceDashboardData();
        return res.render('erpmro/dashboard', {
            title: 'Tổng quan',
            layout: 'erpmro',
            erpmroPage: true,
            erpmroDashboardPage: true,
            ...buildFleetDashboard(data, req.query)
        });
    } catch (error) {
        return next(error);
    }
});

router.get('/pc-assets', (_req, res) => res.redirect(301, '/management/pc-assets'));

router.use(maintenancePlanRouter);
router.use(workOrderRouter);
router.use(repairHistoryRouter);
router.use(machineRouter);
router.use(partsRouter);
router.use(documentsRouter);

export default router;
