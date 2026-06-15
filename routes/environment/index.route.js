import express from 'express';
import axios from 'axios';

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
    resolveDateKey
} from './environment.helpers.js';
import {
    createWorkBookSensorData,
    sendResponseExcelDownload
} from '../../utils/helpers.js';

const DEFAULT_LIMIT = 10;
const WEATHER_KEY = process.env.WEATHER_KEY;

const router = express.Router();

function disableCache(req, res, next) {
    res.setHeader('Cache-Control', 'no-store');
    next();
}

router.get('/', disableCache, authenticate, (req, res) => {
    return renderEnvironmentDashboard(req, res);
});

router.use(authenticate);

router.get('/api/weather', async (req, res) => {
    try {
        const lat = 15.211005;
        const lon = 108.782677;
        const url = `https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lon}&appid=${WEATHER_KEY}&units=metric&lang=en`;
        const response = await axios.get(url);
        res.json(response.data);
    } catch (error) {
        console.error('API /environment/weather error', error);
        res.status(500).json({ error: 'Failed to fetch weather data' });
    }
});

router.get('/api/sensor-data/:id', async (req, res) => {
    try {
        const date = resolveDateKey(req.query.time);
        const rows = await getDataByDate(date, '', '', req.params.id);
        res.json(buildLatestSensorPayload(rows[0]));
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/api/sensor-data', async (req, res) => {
    try {
        const date = resolveDateKey(req.query.time);
        const sensors = await getLastDataSensorsInDate(date);
        res.json({
            sensors: sensors.map((row) => buildLatestSensorPayload(row))
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/api/sensor-last-data', async (req, res) => {
    try {
        const date = resolveDateKey(req.query.time);
        const sensors = await getLastDataSensorsInDate(date);
        res.json({
            sensors: sensors.map((row) => buildLatestSensorPayload(row))
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/api/factory-last-data', async (req, res) => {
    try {
        const data = await getLastDataEachFactory();
        res.json({
            factoryLastData: normalizeFactoryLastData(data)
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/api/factory-status', async (req, res) => {
    try {
        const factoryLastData = normalizeFactoryLastData(await getLastDataEachFactory());
        res.json({ factoryLastData });
    } catch (error) {
        console.error('API /environment/factory-status error', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/api/chart-data', async (req, res) => {
    try {
        const { factory, location = '', sensor_id = '', time } = req.query;
        const date = resolveDateKey(time);
        const hasSensorFilters = String(location).trim() !== '' || String(sensor_id).trim() !== '';
        const rows = hasSensorFilters
            ? await getDataChartByDate(factory, location, sensor_id, date)
            : await getDataChartByFactoryAndDate(factory, date);

        res.json({
            labels: rows.map((item) => (hasSensorFilters ? `${item.hour}h` : item.hour)),
            temperatures: rows.map((item) => item.avg_temperature),
            humidities: rows.map((item) => item.avg_humidity),
            sounds: rows.map((item) => item.avg_sound),
            lights: rows.map((item) => item.avg_light)
        });
    } catch (error) {
        console.error('API /environment/chart-data error', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/api/chart-data-daily-average', async (req, res) => {
    try {
        const { factory, time } = req.query;
        const date = resolveDateKey(time);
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
    } catch (error) {
        console.error('API /environment/chart-data-daily-average error', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/api/filter', async (req, res) => {
    try {
        const { factory, location, sensor_id, time } = req.query;
        const date = resolveDateKey(time);
        const filteredRows = await getDataByDate(date, factory, location, sensor_id);
        const { paginatedRows, currentPage, totalPages, limit } = paginateRows(
            filteredRows,
            req.query.page,
            10
        );

        res.json({
            details: formatDetailRows(paginatedRows),
            currentPage,
            limit,
            totalPages
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/api/export-excel', async (req, res) => {
    try {
        const { factory, location, sensor_id, time } = req.query;
        const date = resolveDateKey(time);
        const filteredRows = await getDataByDate(date, factory, location, sensor_id);

        await sendResponseExcelDownload(
            res,
            createWorkBookSensorData(filteredRows),
            `SensorData_${factory}_${location}_${sensor_id}_${date}.xlsx`
        );
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/api/search', async (req, res) => {
    try {
        const { factory } = req.query;
        const sensors = await getSensorsByFactory(factory);
        res.json({ sensors });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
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
