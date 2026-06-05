import express from 'express';
import moment from 'moment-timezone';

import { authenticate, authorize } from '../../middlewares/middleware.js';
import { getLastDataEachFactory } from '../../models/sensor_data.model.js';
import {
    environmentReportCameras,
    environmentReportFactories
} from '../../config/environment_report.js';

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
            max_timestamp: data.max_timestamp ? formatTimestamp(data.max_timestamp) : data.max_timestamp
        };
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

const reportAccess = [authenticate, authorize(['ADMIN', 'SYSADMIN'])];

router.get('/', reportAccess, (req, res) => {
    res.redirect('/report/factory-environment');
});

router.get('/factory-environment', reportAccess, async (req, res) => {
    try {
        const factoryLastData = mapFactoryLastData(await getLastDataEachFactory());

        res.locals.pageTitle = 'Environment Report';
        res.render('report/index', {
            factoryLastData,
            reportFactories: environmentReportFactories,
            reportCameras: environmentReportCameras
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

export default router;
