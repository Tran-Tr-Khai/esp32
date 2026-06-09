import express from 'express';
var router = express.Router();
import { getDataByDate, getLastDataEachFactory, getLastDataSensorsInDate, getSensorsByFactory } from '../../models/sensor-data.model.js';
import { authenticate } from '../../middlewares/middleware.js';
import { convertDateFormat, createWorkBookSensorData, formatTimestamp, formatToTime, sendResponseExcelDownload } from '../../utils/helpers.js';

router.use((req, res, next) => {
    // Tắt cache cho tất cả các request GET không phải là API
    if (req.method === 'GET' && !req.path.startsWith('/api/')) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
    }
    next(); // Chuyển request đến handler tiếp theo
});

// trang chu
router.get('/', authenticate, (req, res, next) => {
    res.render('sensors');
});

// Sample sensor data (replace with database query)
function generateSensorData(numSensors = 32) {
    const sensors = [];

    for (let i = 1; i <= numSensors; i++) {
        sensors.push({
            sensorId: `sensor${i}`,
            temperature: (Math.random() * (50 - 20) + 20).toFixed(1), // Random temperature between 20°C and 50°C
            humidity: (Math.random() * (80 - 40) + 40).toFixed(1), // Random humidity between 40% and 80%
            sound: (Math.random() * (80 - 30) + 30).toFixed(1), // Random sound level between 30dB and 80dB
            light: (Math.random() * (1000 - 100) + 100).toFixed(1) // Random light intensity between 100 Lux and 1000 Lux
        });
    }

    return sensors;
}

// Generate 32 sensor data entries
const sensorData = generateSensorData(32);

// API to get sensor data
router.get("/sensor-data/:id", authenticate, (req, res) => {
    const sensorId = req.params.id;
    res.json(sensorData.find(item => item.sensorId == sensorId) || { temperature: "N/A", humidity: "N/A" });
});

// API to get sensor data
router.get("/sensor-data", authenticate, (req, res) => {
    let { factory } = req.query;
    res.json({ sensors: sensorData });
});


router.get("/api/sensor-last-data", authenticate, async (req, res) => {
    try {
        let { time } = req.query;
        if (!time || time == '') {
            time = new Date().toISOString().split('T')[0]; // get data today
        }
        let data = await getLastDataSensorsInDate(time);
        data.forEach(detail => {
            detail.time = formatToTime(detail.timestamp); 
        });
        res.json({sensors: data});
    } catch (error) {
        res.status(500).json({ error: "Internal Server Error" });
    }
});

router.get("/api/factory-last-data", authenticate, async (req, res) => {
    try {
        const data = await getLastDataEachFactory();
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: "Internal Server Error" });
    }
});

router.get("/filter", authenticate, async (req, res) => {
    let { factory, location, sensor_id, time } = req.query;
    // console.log('/sensors/filter', factory, sensor_id, location, time);

    let page = parseInt(req.query.page) || 1; // Get the current page
    let limit = 20; // Number of items per page
    let startIndex = (page - 1) * limit;
    let endIndex = page * limit;

    let date;
    if (time && time != '') {
        date = convertDateFormat(time);
    }
    else {
        date = new Date().toISOString().split('T')[0]; // get data today
    }
    let filteredData = await getDataByDate(date);

    // Apply filters if they are selected
    if (factory && factory !== "") {
        filteredData = filteredData.filter(item => item.factory.trim() == factory);
    }
    if (location && location !== "") {
        filteredData = filteredData.filter(item => item.location.trim() == location);
    }
    if (sensor_id && sensor_id !== "") {
        filteredData = filteredData.filter(item => item.sensor_id.trim() == sensor_id);
    }

    let paginatedData = filteredData.slice(startIndex, endIndex); // Slice the data

    paginatedData.forEach(detail => {
        detail.timestamp = formatTimestamp(detail.timestamp);
    });

    res.json({
        details: paginatedData,
        currentPage: page,
        limit,
        totalPages: Math.ceil(filteredData.length / limit)
    });
});

router.get("/export-excel", authenticate, async (req, res) => {
    let { factory, location, sensor_id, time } = req.query;
    // console.log('/sensors/export-excel', factory, sensor_id, location, time);

    let date;
    if (time && time != '') {
        date = convertDateFormat(time);
    }
    else {
        date = new Date().toISOString().split('T')[0]; // get data today
    }
    let filteredData = await getDataByDate(date);

    // Apply filters if they are selected
    if (factory && factory !== "") {
        filteredData = filteredData.filter(item => item.factory.trim() == factory);
    }
    if (location && location !== "") {
        filteredData = filteredData.filter(item => item.location.trim() == location);
    }
    if (sensor_id && sensor_id !== "") {
        filteredData = filteredData.filter(item => item.sensor_id.trim() == sensor_id);
    }

    await sendResponseExcelDownload(res, createWorkBookSensorData(filteredData), `SensorData_${factory}_${location}_${sensor_id}_${date}.xlsx`);
});

router.get("/search", authenticate, async (req, res) => {
    let { factory } = req.query;
    let data = await getSensorsByFactory(factory);
    res.json({
        sensors: data,
    });
});

export default router;