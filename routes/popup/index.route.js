import express from 'express';

import { authenticate, authorize } from '../../middlewares/middleware.js';
import { getEnvironmentSnapshot } from '../environment/environment.collector.js';
import { environmentCameras, environmentFactories } from '../../public/js/features/environment/environment-config.js';
import { buildFactoryStatusFromRealtime } from '../environment/environment.helpers.js';

const router = express.Router();

function buildPopupWorkshopColumns(factoryLastData) {
    return environmentFactories.map((factory, index) => ({
        ...factory,
        factoryData: factoryLastData?.[index] || null,
        cameras: environmentCameras
            .map((camera, cameraIndex) => ({ ...camera, popupIndex: cameraIndex }))
            .slice(index * 2, index * 2 + 2)
    }));
}

router.use((req, res, next) => {
    if (req.method === 'GET') {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
    }
    next();
});

router.use(authenticate, authorize(['ADMIN', 'SYSADMIN']));

router.get('/', (req, res) => {
    res.redirect('/popup/env');
});

router.get('/env', async (req, res) => {
    try {
        const factoryLastData = buildFactoryStatusFromRealtime(await getEnvironmentSnapshot());

        res.locals.pageTitle = 'Factory Environment';
        res.render('environment/popup', {
            dashboardModals: true,
            environmentPopupPage: true,
            factoryLastData,
            environmentFactories,
            environmentCameras,
            popupWorkshopColumns: buildPopupWorkshopColumns(factoryLastData)
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/sol', (req, res) => {
    res.locals.pageTitle = 'Solar';
    res.render('popup/popup-solar', {
        dashboardModals: true,
        popupSolarCamera: {
            cameraKey: '8.1',
            label: '8.1',
            workshop: 'Workshop 1',
            ip: '192.168.10.115',
            canvasId: 'popup-solar-camera-81'
        }
    });
});

router.get('/water', (req, res) => {
    res.locals.pageTitle = 'Water System';
    res.render('popup/popup-water', {
        dashboardModals: true,
        popupWaterCameras: [
            {
                cameraKey: '10.2',
                label: '10.2',
                workshop: 'Dirty Water System',
                ip: '192.168.10.151',
                canvasId: 'popup-water-camera-102'
            },
            {
                cameraKey: '4.2',
                label: '4.2',
                workshop: 'Circulation Water System',
                ip: '192.168.10.154',
                canvasId: 'popup-water-camera-42'
            }
        ]
    });
});

router.get('/electric-realtime', (req, res) => {
    res.locals.pageTitle = 'Electricity Realtime Diagram';
    res.render('popup/popup-electric-realtime');
});

router.get('/electric', (req, res) => {
    res.locals.pageTitle = 'Electricity Distribution';
    res.render('popup/popup-electric');
});

router.get('/electric-report', (req, res) => {
    res.locals.pageTitle = 'Electricity Report';
    res.render('popup/popup-electric-report');
});

export default router;
