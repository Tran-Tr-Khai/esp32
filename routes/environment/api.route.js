import express from 'express';
import axios from 'axios';
import moment from 'moment-timezone';

import { authenticate } from '../../middlewares/middleware.js';
import {
    getDataChartByFactoryAndDate,
    getLastDataEachFactory
} from '../../models/sensor-data.model.js';
import { convertDateFormat } from '../../utils/helpers.js';

const router = express.Router();

const formatTimestamp = (date) => moment.utc(date).format('HH:mm:ss DD/MM/YYYY');
const WEATHER_KEY = process.env.WEATHER_KEY;

router.use(authenticate);

router.get('/weather', async (req, res) => {
    try {
        const lat = 15.211005;
        const lon = 108.782677;
        const url = `https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lon}&appid=${WEATHER_KEY}&units=metric&lang=en`;
        const response = await axios.get(url);
        res.json(response.data);
    } catch (error) {
        console.error('API /api/env/weather error', error);
        res.status(500).json({ error: 'Failed to fetch weather data' });
    }
});

router.get('/factory-status', async (req, res) => {
    try {
        const factoryLastData = [null, null, null, null];
        const factoryIndex = { F1: 0, F2: 1, F3: 2, F4: 3 };
        const results = await getLastDataEachFactory();

        results.forEach((result) => {
            const index = factoryIndex[result.factory.trim()];
            if (index !== undefined) {
                factoryLastData[index] = result;
            }
        });

        const formattedData = factoryLastData.map((data) => {
            if (data?.max_timestamp) {
                data.max_timestamp = formatTimestamp(data.max_timestamp);
            }
            return data;
        });

        res.json({ factoryLastData: formattedData });
    } catch (error) {
        console.error('API /api/env/factory-status error', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/chart-data', async (req, res) => {
    try {
        const { factory, time } = req.query;
        const date = time ? convertDateFormat(time) : new Date().toISOString().split('T')[0];
        const filteredData = await getDataChartByFactoryAndDate(factory, date);

        res.json({
            labels: filteredData.map((item) => item.hour),
            temperatures: filteredData.map((item) => item.avg_temperature),
            humidities: filteredData.map((item) => item.avg_humidity),
            sounds: filteredData.map((item) => item.avg_sound),
            lights: filteredData.map((item) => item.avg_light)
        });
    } catch (error) {
        console.error('API /api/env/chart-data error', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

export default router;
