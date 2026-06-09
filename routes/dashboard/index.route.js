import express from 'express';
var router = express.Router();
import moment from "moment-timezone";
import { getDataByDate, getLastDataEachFactory } from '../../models/sensor-data.model.js';
import { authenticate } from '../../middlewares/middleware.js';
import { convertDateFormat, createWorkBookSensorData, sendResponseExcelDownload } from '../../utils/helpers.js';

const formatTimestamp = (date) => {
    return moment.utc(date).format("HH:mm:ss DD/MM/YYYY");
};

router.use((req, res, next) => {
    // Middleware này sẽ chạy cho tất cả các route trong file này.
    // Chúng ta chỉ tắt cache cho các trang HTML (không phải API).
    if (req.method === 'GET' && !req.path.startsWith('/api/')) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
    }
    next(); // Chuyển tiếp request đến handler của route
});


const renderEnvironmentDashboard = async (req, res, next) => {
    try {
        var now = new Date();

        res.locals.isHomepage = true;

        res.locals.pageTitle = 'Environment';

        // get data for 4 factory
        const results = await getLastDataEachFactory();

        let factoryLastData = [null, null, null, null];
        results.forEach(result=>{
            switch(result.factory.trim()) {
                case "F1":
                    factoryLastData[0] = result;
                    break;
                case "F2":
                    factoryLastData[1] = result;
                    break;
                case "F3":
                    factoryLastData[2] = result;
                    break;
                case "F4":
                    factoryLastData[3] = result;
                    break;
            }
        });

        factoryLastData.forEach(data => {
            if(data && data.max_timestamp) {
                data.max_timestamp = formatTimestamp(data.max_timestamp);
            }
        });
        
        // get data today
        const today = new Date().toISOString().split('T')[0];
        let data = await getDataByDate(today);

        let page = parseInt(req.query.page) || 1; // Get the current page
        let limit = 10; // Number of items per page
        let startIndex = (page - 1) * limit;
        let endIndex = page * limit;

        let paginatedData = data.slice(startIndex, endIndex); // Slice the data

        paginatedData.forEach(detail => {
            detail.timestamp = formatTimestamp(detail.timestamp);
        });

        res.render('dashboard', {
            factoryLastData: factoryLastData,
            details: paginatedData,
            currentPage: page,
            totalPages: Math.ceil(data.length / limit),
            limit
        });
    }
    catch (e) {
        console.log(e);
        res.status(500).json({ error: "Internal Server Error" });
    }
};

// trang chu dashboard moi truong
router.get('/', authenticate, renderEnvironmentDashboard);
router.get('/dashboard', authenticate, renderEnvironmentDashboard);
router.get('/environment', authenticate, renderEnvironmentDashboard);

const filterEnvironmentDashboard = async (req, res) => {
    let { factory, location, sensor_id, time } = req.query;

    let page = parseInt(req.query.page) || 1; // Get the current page
    let limit = 10; // Number of items per page
    let startIndex = (page - 1) * limit;
    let endIndex = page * limit;

    // get data today
    let date = new Date().toISOString().split('T')[0];
    if (time && time != '') {
        date = convertDateFormat(time);
    }
    let filteredData = await getDataByDate(date, factory, location, sensor_id);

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
};

router.get("/dashboard/filter", authenticate, filterEnvironmentDashboard);
router.get("/environment/filter", authenticate, filterEnvironmentDashboard);

const exportEnvironmentDashboardExcel = async (req, res) => {
    let { factory, location, sensor_id, time } = req.query;

    console.log("environment/export-excel", factory, location, time);

    // get data today
    let date = new Date().toISOString().split('T')[0];
    if (time && time != '') {
        date = convertDateFormat(time);
    }
    let sampleData = await getDataByDate(date, factory, location, sensor_id);

    await sendResponseExcelDownload(res, createWorkBookSensorData(sampleData), `SensorData_${factory}_${location}_${date}.xlsx`);
};

router.get("/dashboard/export-excel", authenticate, exportEnvironmentDashboardExcel);
router.get("/environment/export-excel", authenticate, exportEnvironmentDashboardExcel);

// API to get sensor data
router.get("/api/sensor-data/:id", authenticate, (req, res) => {
    const sensorId = req.params.id;
    res.json(sensorData.find(item => item.sensorId == sensorId) || { temperature: "N/A", humidity: "N/A" });
});

// API to get sensor data
router.get("/api/sensor-data", authenticate, (req, res) => {
    let { factory } = req.query;
    res.json({ sensors: sensorData });
});

export default router;
