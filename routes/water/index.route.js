import express from 'express';
import expressWs from 'express-ws'; 
import axios from 'axios';
import cors from 'cors';
import dotenv from 'dotenv';
import { getLocations, getDevices, getAvailableParams, getHistoryData, getFlowMeterStatuses } from '../../models/fm.model.js';
import { getWaterAlarmHistory } from '../../models/waterAlarm.model.js';
import { 
    getAllLocationsSummary, 
    getDailyVolumeByLocation, 
    getMonthlyVolumeByLocation,
    getYearlyLocationsSummary,
    getLocations as getReportLocations
} from '../../models/fm_report.model.js';
import { authenticate } from '../../middlewares/middleware.js';

dotenv.config();

const router = express.Router(); 

router.use(cors({
    origin: '*',
    credentials: true
}));

expressWs(router);

const PYTHON_API_URL = process.env.PYTHON_API_URL; 
const POLL_INTERVAL_MS = parseInt(process.env.POLL_INTERVAL_MS, 10);

let systemState = {
    flowmeter_config: {}, 
    flow_data: {}, 
    last_updated: null
}

async function syncConfigFromPython () {
    try {
        console.log(`Fetching config from Python (${PYTHON_API_URL})...`);
        const response = await axios.get(`${PYTHON_API_URL}/flowmeter_config`, {timeout: 5000});
        if (response.data && response.data.flowmeter_config) {
            systemState.flowmeter_config = response.data.flowmeter_config; 
            console.log(`Config synced: ${Object.keys(systemState.flowmeter_config).length} meters.`);
        }
    } catch (e) {
        console.error('Failed to sync config from Python server', e.message);
        setTimeout(syncConfigFromPython, 15000);
    }
}

async function pollDataFromPython() {
    try {
        const response = await axios.get(`${PYTHON_API_URL}/flowmeter_data`, {timeout: 5000});
        if (response.data && response.data.flowmeter_states) {
            systemState.flow_data = response.data.flowmeter_states; 
            systemState.last_updated = new Date().toISOString(); 

            // Get device online/offline statuses
            const deviceStatuses = await getFlowMeterStatuses();

            broadcastToclients('flowmeter_states', {
                current_time: systemState.last_updated,
                flowmeter_states: systemState.flow_data,
                device_statuses: deviceStatuses
            });   
        }
    } catch (e) {
        console.error('Failed to poll data from Python server', e.message);
    }
}

setInterval(pollDataFromPython, POLL_INTERVAL_MS); 

const wsClients = new Set(); 

function broadcastToclients(type, payload) {
    if (wsClients.size === 0) return; 
    const message = JSON.stringify({ type, payload });
    wsClients.forEach((ws) => {
        if (ws.readyState === ws.OPEN) {
            ws.send(message);
        }
    });
}

if (router.ws) {
    router.ws('/ws', async (ws, req) => {
        wsClients.add(ws);
        console.log(`Client connected. Total: ${wsClients.size}`);
        
        try {
            const deviceStatuses = await getFlowMeterStatuses();
            ws.send(JSON.stringify({
                type: 'flowmeter_update', 
                payload: {
                    current_time: systemState.last_updated,
                    flowmeter_states: systemState.flow_data,
                    device_statuses: deviceStatuses
                }
            }));
        } catch (err) {
            ws.send(JSON.stringify({
                type: 'flowmeter_update', 
                payload: {
                    current_time: systemState.last_updated,
                    flowmeter_states: systemState.flow_data
                }
            }));
        }
        ws.on('close', () => wsClients.delete(ws));
    }); 
}
 

router.use((req, res, next) => {
    if (req.method === 'GET') {
        const isApiRequest = req.path.startsWith('/api/');
        if (!isApiRequest) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
        }
    }
    next();
});

router.get('/', authenticate, (req, res) => {
    try {
        res.render('water/index.hbs');
    } catch (e) {
        console.error('Render water view error', e);
        res.status(500).send('Internal Server Error');
    }
});

// Water Report & Data page
router.get('/report', authenticate, (req, res) => {
    res.render('water/fm_report');
});

// Water Alarm 2100 SCADA Dashboard
router.get('/alarm', authenticate, (req, res) => {
    try {
        res.render('water/wateralarm.hbs');
    } catch (e) {
        console.error('Render wateralarm view error', e);
        res.status(500).send('Internal Server Error');
    }
});

// Water Alarm 2700 SCADA Dashboard
router.get('/alarm2700', authenticate, (req, res) => {
    try {
        res.render('water/alarm2700.hbs');
    } catch (e) {
        console.error('Render alarm2700 view error', e);
        res.status(500).send('Internal Server Error');
    }
});

router.get('/flowmeter_config', authenticate, (req, res) => {
    res.json({ flowmeter_config: systemState.flowmeter_config });
}); 

router.get('/flowmeter_data', authenticate, async (req, res) => {
    try {
        const deviceStatuses = await getFlowMeterStatuses();
        res.json({
            current_time: systemState.last_updated,
            flowmeter_states: systemState.flow_data,
            device_statuses: deviceStatuses
        });
    } catch (err) {
        console.error('Error fetching flowmeter data:', err);
        res.json({
            current_time: systemState.last_updated,
            flowmeter_states: systemState.flow_data
        });
    }
});

router.use('/api', authenticate);

// Water Alarm — proxy real-time status from Python Ingestion Service RAM cache (Layer 2 BFF rule)
router.get('/api/wateralarm/status', async (req, res) => {
    try {
        const response = await axios.get(`${PYTHON_API_URL}/wateralarm/status`, { timeout: 5000 });
        res.json(response.data);
    } catch (err) {
        console.error('[water] wateralarm/status proxy error:', err.message);
        res.status(502).json({ status: 'error', message: 'Upstream service unavailable' });
    }
});

// Water Alarm — last N history records for a given system_id
router.get('/api/wateralarm/history', async (req, res) => {
    const { system_id, limit } = req.query;
    if (!system_id) return res.status(400).json({ status: 'error', message: 'system_id required' });
    try {
        const rows = await getWaterAlarmHistory(system_id, parseInt(limit, 10) || 10);
        res.json({ status: 'success', data: rows });
    } catch (err) {
        console.error('[water] wateralarm/history DB error:', err.message);
        res.status(500).json({ status: 'error', message: 'Database query failed' });
    }
});

router.get('/api/fm_location', async (req, res) => {
    try {
        const list = await getLocations();
        res.json({ locations: list }); 
    } catch (err) {
        console.error('error details:', err); 
        res.status(500).json({error: 'Failed to fetch Locations'});
    }
}); 



router.get('/api/params', async(req, res) => {
    try {
        const location = req.query.location || null;
        const params = await getAvailableParams(location);
        res.json({ params}); 
    } catch (err) {
        console.error('error details:', err); 
        res.status(500).json({error: 'Failed to fetch Available Parameters'});
    }
})

router.get('/api/history', async (req, res) => {
    try {
        const { location, id, devices, device, param, from, to, granularity } = req.query;

        if (!param || !from || !to) {
            return res.status(400).json({ error: 'Missing required parameters' });
        }

        // Accept device selection via `devices` (CSV or array), `id`, or `device`.
        let deviceSelector = devices || id || device || null;

        // If no device selector provided, prefer devices whose id starts with 'WT' for water pages
        if (!deviceSelector && location) {
            try {
                const list = await getDevices(location);
                const wtList = (list || []).filter(d => typeof d === 'string' ? d.toUpperCase().startsWith('WT') : (d.id || '').toUpperCase().startsWith('WT'));
                if (wtList.length > 0) {
                    // pass as CSV
                    deviceSelector = wtList.join(',');
                } else if (list && list.length > 0) {
                    // fallback to all devices for location
                    deviceSelector = (list.map(d => typeof d === 'string' ? d : (d.id || d))).join(',');
                }
            } catch (e) {
                console.error('Failed to auto-select WT devices:', e);
            }
        }

        const result = await getHistoryData(location, deviceSelector, param, from, to, granularity);
        res.json(result);
    } catch (err) {
        console.error('Error fetching history:', err);
        res.status(500).json({ error: 'Failed to fetch history data' });
    }
});

// API: Report - Get all locations summary
router.get('/api/report/all_locations_summary', async (req, res) => {
    try {
        // Get month and year from query params, default to current month
        let month = parseInt(req.query.month);
        let year = parseInt(req.query.year);
        
        const today = new Date();
        if (!month || isNaN(month) || month < 1 || month > 12) {
            month = today.getMonth() + 1;
        }
        if (!year || isNaN(year)) {
            year = today.getFullYear();
        }
        
        const summary = await getAllLocationsSummary(month, year);
        res.json({ locations: summary });
    } catch (err) {
        console.error('[Report] all_locations_summary error:', err);
        res.status(500).json({ error: err.message });
    }
});

// API: Report - Get yearly consumption per location (DB value + manual offsets applied client-side)
router.get('/api/report/yearly_summary', async (req, res) => {
    try {
        const year = parseInt(req.query.year) || new Date().getFullYear();
        const data = await getYearlyLocationsSummary(year);
        res.json({ locations: data });
    } catch (err) {
        console.error('[Report] yearly_summary error:', err);
        res.status(500).json({ error: err.message });
    }
});

// API: Report - Get locations list for filter
router.get('/api/report/locations', async (req, res) => {
    try {
        const locations = await getReportLocations();
        res.json({ locations });
    } catch (err) {
        console.error('[Report] locations error:', err);
        res.status(500).json({ error: err.message });
    }
});

// API: Report - Get daily volume by location
router.get('/api/report/daily_volume', async (req, res) => {
    try {
        const locations = req.query.locations ? req.query.locations.split(',') : [];
        
        let month = parseInt(req.query.month);
        let year = parseInt(req.query.year);
        
        const today = new Date();
        if (!month || isNaN(month) || month < 1 || month > 12) {
            month = today.getMonth() + 1;
        }
        if (!year || isNaN(year)) {
            year = today.getFullYear();
        }
        
        const startDate = `${year}-${month.toString().padStart(2, '0')}-01`;
        const lastDay = new Date(year, month, 0).getDate();
        const endDate = `${year}-${month.toString().padStart(2, '0')}-${lastDay.toString().padStart(2, '0')}`;

        const data = await getDailyVolumeByLocation(locations, startDate, endDate);
        res.json({ data });
    } catch (err) {
        console.error('[Report] daily_volume error:', err);
        res.status(500).json({ error: err.message });
    }
});

// API: Report - Get monthly volume by location
router.get('/api/report/monthly_volume', async (req, res) => {
    try {
        const locations = req.query.locations ? req.query.locations.split(',') : [];
        const year = parseInt(req.query.year) || new Date().getFullYear();

        const data = await getMonthlyVolumeByLocation(locations, year);
        res.json({ data });
    } catch (err) {
        console.error('[Report] monthly_volume error:', err);
        res.status(500).json({ error: err.message });
    }
});
 
syncConfigFromPython(); 
export default router;
