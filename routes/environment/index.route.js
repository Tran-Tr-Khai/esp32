import express from 'express';
import axios from 'axios';
import WebSocket from 'ws';

import { authenticate } from '../../middlewares/middleware.js';
import {
    getDataByDate,
    getDataChartByFactoryAndDate,
    getDataChartByFactoryAndMonth,
    getDataChartByDate,
    getLastDataSensorsInDate,
    getSensorsByFactory
} from '../../models/environment/model.js';
import {
    EnvironmentCollectorError,
    getEnvironmentRealtimeUrl,
    getEnvironmentSnapshot
} from './environment.collector.js';
import {
    buildFactoryStatusFromRealtime,
    buildLatestSensorPayload,
    EnvironmentRequestError,
    formatDetailRows,
    getLocalTodayDateKey,
    paginateRows,
    resolveDateKey
} from './environment.helpers.js';
import { createWorkBookSensorData, sendResponseExcelDownload } from '../../utils/helpers.js';

const DEFAULT_LIMIT = 10;
const WEATHER_LOCATION = Object.freeze({ lat: 15.211005, lon: 108.782677 });
const WEATHER_KEY = process.env.WEATHER_KEY;

export default function environmentRouter() {
    const router = express.Router();

function disableCache(_req, res, next) {
    res.setHeader('Cache-Control', 'no-store');
    next();
}
function sendApiError(res, error, label) {
    console.error(`[Environment] ${label}`, error);
    const status = error instanceof EnvironmentRequestError ? 400 : error instanceof EnvironmentCollectorError ? 502 : 500;
    res.status(status).json({
        error: error instanceof EnvironmentRequestError ? error.message : status === 502
            ? 'Environment collector is unavailable'
            : 'Internal Server Error'
    });
}
function bridgeRealtimeWebSocket(client, req) {
    if (!req.session?.user) {
        client.close(1008, 'Authentication required');
        return;
    }

    const upstream = new WebSocket(getEnvironmentRealtimeUrl());
    const closeUpstream = () => {
        if (upstream.readyState === WebSocket.OPEN || upstream.readyState === WebSocket.CONNECTING) {
            upstream.close();
        }
    };

    upstream.on('message', (data, isBinary) => {
        if (isBinary || client.readyState !== WebSocket.OPEN) return;

        try {
            const snapshot = JSON.parse(data.toString());
            client.send(JSON.stringify({ factoryLastData: buildFactoryStatusFromRealtime(snapshot) }));
        } catch (error) {
            console.error('[Environment] Invalid realtime collector payload', error.message);
            client.close(1011, 'Invalid collector payload');
        }
    });
    upstream.on('error', (error) => {
        console.error('[Environment] Realtime collector connection failed', error.message);
        if (client.readyState === WebSocket.OPEN) client.close(1011, 'Collector unavailable');
    });
    upstream.on('close', () => {
        if (client.readyState === WebSocket.OPEN) client.close(1011, 'Collector disconnected');
    });
    client.on('close', closeUpstream);
    client.on('error', closeUpstream);
}

router.get('/', disableCache, authenticate, (req, res) => renderEnvironmentDashboard(req, res));
router.ws('/realtime', bridgeRealtimeWebSocket);
router.use(authenticate);

router.get('/api/weather', async (_req, res) => {
    try {
        if (!WEATHER_KEY) throw new Error('WEATHER_KEY is not configured');

        const response = await axios.get('https://api.openweathermap.org/data/2.5/weather', {
            params: {
                lat: 15.211005,
                lon: 108.782677,
                appid: WEATHER_KEY,
                units: 'metric',
                lang: 'en'
            },
            timeout: 5_000
        });
        res.json(response.data);
    } catch (error) {
        console.error('[Environment] Weather request failed', error.message);
        res.status(502).json({ error: 'Weather data is unavailable' });
    }
});

router.get('/api/sensor-data/:id', async (req, res) => {
    try {
        const rows = await getDataByDate(resolveDateKey(req.query.time), '', '', req.params.id);
        res.json(buildLatestSensorPayload(rows[0]));
    } catch (error) {
        sendApiError(res, error, 'Sensor data request failed');
    }
});

router.get(['/api/sensor-data', '/api/sensor-last-data'], async (req, res) => {
    try {
        const sensors = await getLastDataSensorsInDate(resolveDateKey(req.query.time));
        res.json({ sensors: sensors.map(buildLatestSensorPayload) });
    } catch (error) {
        sendApiError(res, error, 'Latest sensor request failed');
    }
});

router.get(['/api/factory-last-data', '/api/factory-status'], async (_req, res) => {
    try {
        res.json({ factoryLastData: buildFactoryStatusFromRealtime(await getEnvironmentSnapshot()) });
    } catch (error) {
        sendApiError(res, error, 'Realtime status request failed');
    }
});

router.get('/api/chart-data', async (req, res) => {
    try {
        const { factory = '', location = '', sensor_id: sensorId = '', time } = req.query;
        const date = resolveDateKey(time);
        const rows = location || sensorId
            ? await getDataChartByDate(factory, location, sensorId, date)
            : await getDataChartByFactoryAndDate(factory, date);

        res.json({
            labels: rows.map((item) => `${item.hour}h`),
            temperatures: rows.map((item) => item.avg_temperature),
            humidities: rows.map((item) => item.avg_humidity),
            sounds: rows.map((item) => item.avg_sound),
            lights: rows.map((item) => item.avg_light)
        });
    } catch (error) {
        sendApiError(res, error, 'Chart request failed');
    }
});

router.get('/api/chart-data-daily-average', async (req, res) => {
    try {
        const rows = await getDataChartByFactoryAndMonth(req.query.factory, resolveDateKey(req.query.time));
        res.json({
            rows: rows.map((item) => ({
                date: item.date,
                temperatures: item.avg_temperature,
                humidities: item.avg_humidity,
                sounds: item.avg_sound,
                lights: item.avg_light
            }))
        });
    } catch (error) {
        sendApiError(res, error, 'Monthly chart request failed');
    }
});

router.get('/api/filter', async (req, res) => {
    try {
        const rows = await getDataByDate(
            resolveDateKey(req.query.time),
            req.query.factory,
            req.query.location,
            req.query.sensor_id
        );
        const { paginatedRows, currentPage, totalPages, limit } = paginateRows(rows, req.query.page, DEFAULT_LIMIT);
        res.json({ details: formatDetailRows(paginatedRows), currentPage, limit, totalPages });
    } catch (error) {
        sendApiError(res, error, 'Filter request failed');
    }
});

router.get('/api/export-excel', async (req, res) => {
    try {
        const date = resolveDateKey(req.query.time);
        const rows = await getDataByDate(date, req.query.factory, req.query.location, req.query.sensor_id);
        await sendResponseExcelDownload(
            res,
            createWorkBookSensorData(rows),
            `SensorData_${req.query.factory || 'all'}_${date}.xlsx`
        );
    } catch (error) {
        sendApiError(res, error, 'Export request failed');
    }
});

router.get('/api/search', async (req, res) => {
    try {
        res.json({ sensors: await getSensorsByFactory(req.query.factory) });
    } catch (error) {
        sendApiError(res, error, 'Sensor search request failed');
    }
});

    return router;
}

async function renderEnvironmentDashboard(_req, res) {
    try {
        const [snapshot, todayRows] = await Promise.all([
            getEnvironmentSnapshot(),
            getDataByDate(getLocalTodayDateKey())
        ]);
        const { paginatedRows, currentPage, totalPages, limit } = paginateRows(todayRows, 1, DEFAULT_LIMIT);

        const factoryLastData = buildFactoryStatusFromRealtime(snapshot);
        res.locals.pageTitle = 'Environment';
        res.render('environment/index', {
            environmentPage: true,
            factoryLastData: factoryLastData.map((data) =>
                data?.status === 'connected' ? data : null
            ),
            details: formatDetailRows(paginatedRows),
            hasDetails: paginatedRows.length > 0,
            currentPage,
            totalPages,
            limit
        });
    } catch (error) {
        console.error('[Environment] Dashboard render failed', error);
        res.status(503).render('error', { message: 'Environment data is unavailable' });
    }
}
