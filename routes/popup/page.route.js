import express from 'express';
import moment from 'moment-timezone';

import { authenticate, authorize } from '../../middlewares/middleware.js';
import { getLastDataEachFactory } from '../../models/sensor-data.model.js';
import { popupEnvCameras, popupEnvFactories } from '../../config/popup-environment.js';

const router = express.Router();

const formatTimestamp = (date) => moment.utc(date).format('HH:mm:ss DD/MM/YYYY');

function mapFactoryLastData(results) {
    const factoryLastData = [null, null, null, null];

    results.forEach((result) => {
        switch (result.factory.trim()) {
            case 'F1':
                factoryLastData[0] = result;
                break;
            case 'F2':
                factoryLastData[1] = result;
                break;
            case 'F3':
                factoryLastData[2] = result;
                break;
            case 'F4':
                factoryLastData[3] = result;
                break;
            default:
                break;
        }
    });

    return factoryLastData.map((data) => {
        if (!data) {
            return null;
        }

        return {
            ...data,
            max_timestamp: data.max_timestamp
                ? formatTimestamp(data.max_timestamp)
                : data.max_timestamp
        };
    });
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
        const factoryLastData = mapFactoryLastData(await getLastDataEachFactory());

        res.locals.pageTitle = 'Factory Environment';
        res.render('popup/popup-environment', {
            factoryLastData,
            popupEnvFactories,
            popupEnvCameras
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/sol', (req, res) => {
    res.locals.pageTitle = 'Solar';
    res.render('popup/popup-solar');
});

router.get('/electric', (req, res) => {
    res.locals.pageTitle = 'Electricity Consumption';
    res.render('popup/popup-electric');
});

router.get('/electric-report', (req, res) => {
    res.locals.pageTitle = 'Electricity Report';
    res.render('popup/popup-electric-report');
});

export default router;
