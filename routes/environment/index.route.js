import axios from 'axios';
import express from 'express';

import { authenticate } from '../../middlewares/middleware.js';
import {
    getDataByDate,
    getDataChartByFactoryAndDate,
    getDataChartByFactoryAndMonth,
    getDataChartByDate,
    getLastDataEachFactory,
    getLastDataSensorsInDate,
    getSensorsByFactory
} from '../../models/environment.model.js';
import {
    buildLatestSensorPayload,
    formatDetailRows,
    getLocalTodayDateKey,
    normalizeFactoryLastData,
    paginateRows,
    readOptionalQuery,
    readRequiredQuery,
    resolveDateKey
} from './environment.helpers.js';
import { createWorkBookSensorData, sendResponseExcelDownload } from '../../utils/helpers.js';

const DEFAULT_LIMIT = 10;
const WEATHER_LOCATION = Object.freeze({ lat: 15.211005, lon: 108.782677 });
const WEATHER_KEY = process.env.WEATHER_KEY;

const router = express.Router();

function disableCache(req, res, next) {
    if (req.method === 'GET' && !req.path.startsWith('/api/')) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
    }
    next();
}

function asyncRoute(label, handler) {
    return async (req, res) => {
        try {
            await handler(req, res);
        } catch (error) {
            sendEnvironmentError(res, error, label);
        }
    };
}

function sendEnvironmentError(res, error, label) {
    console.error(`[environment] ${label}:`, error.message);

    if (res.headersSent) return;

    const statusCode = error.statusCode || 500;
    res.status(statusCode).json({
        error: statusCode === 400 ? error.message : 'Internal Server Error'
    });
}

function readFilters(query) {
    return {
        date: resolveDateKey(query.time),
        factory: readOptionalQuery(query.factory, 'factory'),
        location: readOptionalQuery(query.location, 'location'),
        sensorId: readOptionalQuery(query.sensor_id, 'sensor_id', 100)
    };
}

function buildExportFilename({ factory, location, sensorId, date }) {
    const part = (value) => String(value || 'all').replace(/[^a-zA-Z0-9_-]/g, '_');
    return `Environment_${part(factory)}_${part(location)}_${part(sensorId)}_${date}.xlsx`;
}

router.use(disableCache);

router.get('/', authenticate, asyncRoute('render dashboard', renderEnvironmentDashboard));

router.use(authenticate);

router.get(
    '/api/weather',
    asyncRoute('fetch weather', async (req, res) => {
        if (!WEATHER_KEY) {
            return res.status(503).json({ error: 'Weather service unavailable' });
        }

        const response = await axios.get('https://api.openweathermap.org/data/2.5/weather', {
            params: {
                ...WEATHER_LOCATION,
                appid: WEATHER_KEY,
                units: 'metric',
                lang: 'en'
            },
            timeout: 5_000
        });
        res.json(response.data);
    })
);

router.get(
    '/api/sensor-data/:id',
    asyncRoute('fetch sensor data', async (req, res) => {
        const sensorId = readRequiredQuery(req.params.id, 'sensor_id', 100);
        const date = resolveDateKey(req.query.time);
        const rows = await getDataByDate(date, '', '', sensorId);
        res.json(buildLatestSensorPayload(rows[0]));
    })
);

async function sendSensorSnapshot(req, res) {
    const date = resolveDateKey(req.query.time);
    const sensors = await getLastDataSensorsInDate(date);
    res.json({ sensors: sensors.map(buildLatestSensorPayload) });
}

router.get('/api/sensor-data', asyncRoute('fetch sensor snapshots', sendSensorSnapshot));
router.get('/api/sensor-last-data', asyncRoute('fetch sensor snapshots', sendSensorSnapshot));

async function sendFactoryStatus(req, res) {
    const factoryLastData = normalizeFactoryLastData(await getLastDataEachFactory());
    res.json({ factoryLastData });
}

router.get('/api/factory-last-data', asyncRoute('fetch factory status', sendFactoryStatus));
router.get('/api/factory-status', asyncRoute('fetch factory status', sendFactoryStatus));

router.get(
    '/api/chart-data',
    asyncRoute('fetch hourly chart', async (req, res) => {
        const factory = readRequiredQuery(req.query.factory, 'factory');
        const { date, location, sensorId } = readFilters({ ...req.query, factory });
        const hasSensorFilters = Boolean(location || sensorId);
        const rows = hasSensorFilters
            ? await getDataChartByDate(factory, location, sensorId, date)
            : await getDataChartByFactoryAndDate(factory, date);

        res.json({
            labels: rows.map((item) => (hasSensorFilters ? `${item.hour}h` : item.hour)),
            temperatures: rows.map((item) => item.avg_temperature),
            humidities: rows.map((item) => item.avg_humidity),
            sounds: rows.map((item) => item.avg_sound),
            lights: rows.map((item) => item.avg_light)
        });
    })
);

router.get(
    '/api/chart-data-daily-average',
    asyncRoute('fetch daily chart', async (req, res) => {
        const factory = readRequiredQuery(req.query.factory, 'factory');
        const date = resolveDateKey(req.query.time);
        const rows = await getDataChartByFactoryAndMonth(factory, date);

        res.json({
            rows: rows.map((item) => ({
                date: item.date,
                temperatures: item.avg_temperature,
                humidities: item.avg_humidity,
                sounds: item.avg_sound,
                lights: item.avg_light
            }))
        });
    })
);

router.get(
    '/api/filter',
    asyncRoute('filter environment history', async (req, res) => {
        const filters = readFilters(req.query);
        const filteredRows = await getDataByDate(
            filters.date,
            filters.factory,
            filters.location,
            filters.sensorId
        );
        const { paginatedRows, currentPage, totalPages, limit } = paginateRows(
            filteredRows,
            req.query.page,
            DEFAULT_LIMIT
        );

        res.json({
            details: formatDetailRows(paginatedRows),
            currentPage,
            limit,
            totalPages
        });
    })
);

router.get(
    '/api/export-excel',
    asyncRoute('export environment history', async (req, res) => {
        const filters = readFilters(req.query);
        const rows = await getDataByDate(
            filters.date,
            filters.factory,
            filters.location,
            filters.sensorId
        );

        await sendResponseExcelDownload(
            res,
            createWorkBookSensorData(formatDetailRows(rows)),
            buildExportFilename({
                factory: filters.factory,
                location: filters.location,
                sensorId: filters.sensorId,
                date: filters.date
            })
        );
    })
);

router.get(
    '/api/search',
    asyncRoute('search environment sensors', async (req, res) => {
        const factory = readOptionalQuery(req.query.factory, 'factory');
        res.json({ sensors: await getSensorsByFactory(factory) });
    })
);

async function renderEnvironmentDashboard(req, res) {
    const [factoryResults, todayRows] = await Promise.all([
        getLastDataEachFactory(),
        getDataByDate(getLocalTodayDateKey())
    ]);
    const { paginatedRows, currentPage, totalPages, limit } = paginateRows(
        todayRows,
        req.query.page,
        DEFAULT_LIMIT
    );

    res.locals.pageTitle = 'Environment';
    res.render('environment/index', {
        factoryLastData: normalizeFactoryLastData(factoryResults),
        details: formatDetailRows(paginatedRows),
        currentPage,
        totalPages,
        limit
    });
}

export default router;
