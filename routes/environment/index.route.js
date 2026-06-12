import express from 'express';

import { authenticate } from '../../middlewares/middleware.js';
import { getDataByDate, getLastDataEachFactory } from '../../models/environment.model.js';
import {
    formatDetailRows,
    getLocalTodayDateKey,
    normalizeFactoryLastData,
    paginateRows
} from './environment.helpers.js';

const DEFAULT_LIMIT = 10;

const router = express.Router();

function disableCache(req, res, next) {
    res.setHeader('Cache-Control', 'no-store');
    next();
}

router.get('/', disableCache, authenticate, (req, res) => {
    return renderEnvironmentDashboard(req, res);
});

async function renderEnvironmentDashboard(req, res) {
    try {
        const [factoryResults, todayRows] = await Promise.all([
            getLastDataEachFactory(),
            getDataByDate(getLocalTodayDateKey())
        ]);

        const factoryLastData = normalizeFactoryLastData(factoryResults);
        const { paginatedRows, currentPage, totalPages, limit } = paginateRows(
            todayRows,
            req.query.page,
            DEFAULT_LIMIT
        );

        res.locals.pageTitle = 'Environment';
        res.render('environment/index', {
            factoryLastData,
            details: formatDetailRows(paginatedRows),
            currentPage,
            totalPages,
            limit
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
}

export default router;
