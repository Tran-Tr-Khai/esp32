import express from 'express';
var router = express.Router();
import expressWs from 'express-ws';
import { authenticate } from '../../middlewares/middleware.js';
expressWs(router); // Enable WebSocket support on this router
import axios from 'axios';
import {
    createSensorConfig,
    deleteSensorConfig,
    editSensorConfig,
    getConfigByMachineId,
    getConfigBySensorId,
    getHoursMachineWorkingByStatus,
    getLastSensorIdInConfig,
    getListMachines,
    getTimeLineMachineWorking,
    getTimeMachineRunningInMonth,
    getTimeWorkshop2RunningInDate,
    getTimeWorkshop2RunningInMonth,
    getWorkshopMachineRunTime,
    getWorkshopReport
} from '../../models/machine.model.js';
import moment from 'moment';
import {
    convertDateFormat,
    createWorkBookWorkshopReport,
    createWorkBookWS2MachineConfig,
    sendResponseExcelDownload
} from '../../utils/helpers.js';

const DELAY_SEND_WS = 1000;
const MACHINE_INIT_RETRY_MS = 15_000;
const parsedMachineRequestTimeoutMs = Number.parseInt(
    process.env.MACHINE_REQUEST_TIMEOUT_MS || '5000',
    10
);
const MACHINE_REQUEST_TIMEOUT_MS =
    Number.isFinite(parsedMachineRequestTimeoutMs) && parsedMachineRequestTimeoutMs > 0
        ? parsedMachineRequestTimeoutMs
        : 5000;
const MAX_WS_BUFFER_BYTES = 1024 * 1024;
const clients = new Set();
const MACHINE_200_SERVER_URL = process.env.MACHINE_200_SERVER_URL;
let machineBroadcastInFlight = false;

router.use((req, res, next) => {
    // Chỉ áp dụng cho các route render HTML (phương thức GET)
    if (req.method === 'GET') {
        // Kiểm tra xem đây có phải là một yêu cầu API không
        const isApiRequest = req.path.startsWith('/api/');

        // Nếu không phải là API và là GET request, thì tắt cache
        if (!isApiRequest) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
        }
    }
    next(); // Quan trọng: Chuyển quyền điều khiển cho route tiếp theo
});

router.get('/', authenticate, (req, res, next) => {
    try {
        res.render('machine');
    } catch (e) {
        console.log(e);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/workshop-report', authenticate, (req, res, next) => {
    try {
        res.render('machine/workshop-report.hbs');
    } catch (e) {
        console.log(e);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.use('/api', authenticate);
router.get('/api/workshop-report', async (req, res, next) => {
    try {
        let { start_date, end_date, page } = req.query;
        page = page || 1;
        const limit = 20; // Number of items per page
        const startIndex = (page - 1) * limit;
        const endIndex = page * limit;

        const today = new Date().toISOString().split('T')[0];
        start_date = start_date ? convertDateFormat(start_date) : today;
        end_date = end_date ? convertDateFormat(end_date) : today;

        let data = await getWorkshopReport(start_date, end_date);
        const total_pages = Math.ceil(data.length / limit);
        data = data.slice(startIndex, endIndex);

        res.json({ data, current_page: page, limit, total_pages });
    } catch (e) {
        console.log(e);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/api/workshop-report/excel', async (req, res) => {
    let { start_date, end_date } = req.query;

    const today = new Date().toISOString().split('T')[0];
    start_date = start_date ? convertDateFormat(start_date) : today;
    end_date = end_date ? convertDateFormat(end_date) : today;

    let data = await getWorkshopReport(start_date, end_date);
    await sendResponseExcelDownload(
        res,
        createWorkBookWorkshopReport(data),
        `Workshop2_${start_date}_${end_date}.xlsx`
    );
});

router.get('/ws2', authenticate, async (req, res, next) => {
    try {
        await updateMachinesData();
        let machines = MACHINES_DATA;
        res.render('machine/workshop2.hbs', {
            machines,
            timeServer: MACHINE_TIME_SERVER || getCurrentTime()
        });
    } catch (e) {
        console.log(e);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/ws2-fullscreen', authenticate, async (req, res, next) => {
    try {
        let machines = MACHINES_DATA;
        res.render('machine/workshop-fullscreen.hbs', {
            machines,
            layout: false
        });
    } catch (e) {
        console.log(e);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

async function getMachineWorkingTimeByStatus(machineId, fromDate, toDate) {
    const workingData = await getHoursMachineWorkingByStatus(machineId, fromDate, toDate);
    let timeRunning = 0,
        timeStopped = 0,
        timeChangeOver = 0,
        count = 0;

    for (const row of workingData) {
        timeRunning += row['running_hours'];
        timeStopped += row['stopped_hours'];
        timeChangeOver += row['changeover_hours'];
        count++;
    }

    let percentRunning = Math.min(
        100,
        ((timeRunning / (24 * Math.max(count, 1))) * 100).toFixed(2)
    );

    return {
        percentRunning,
        timeRunning,
        timeStopped,
        timeChangeOver
    };
}

router.get('/machine-dashboard/:machine_id', authenticate, async (req, res, next) => {
    try {
        const machine_id = req.params.machine_id;
        res.render('machine/machine-dashboard.hbs', { machine_id });
    } catch (e) {
        console.log(e);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/api/machine-dashboard', authenticate, async (req, res) => {
    try {
        let { machine_id, from_date, to_date } = req.query;
        let dateFormat = new Date().toISOString().split('T')[0];
        let fromDate = dateFormat,
            toDate = dateFormat;
        if (from_date && from_date != '') {
            fromDate = convertDateFormat(from_date);
        }
        if (to_date && to_date != '') {
            toDate = convertDateFormat(to_date);
        }
        const workingTime = await getMachineWorkingTimeByStatus(machine_id, fromDate, toDate);
        res.json({
            workingTime
        });
    } catch (e) {
        console.log(e);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/api/machine-timeline', async (req, res) => {
    try {
        let { machine_id, date } = req.query;
        let dateFormat = new Date().toISOString().split('T')[0];
        if (date && date != '') {
            dateFormat = convertDateFormat(date);
        }
        const data = await getTimeLineMachineWorking(machine_id, dateFormat);
        res.json({
            data
        });
    } catch (e) {
        console.log(e);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/api/machine-month', async (req, res) => {
    try {
        let { machine_id, date } = req.query;
        let dateFormat = new Date().toISOString().split('T')[0];
        if (date && date != '') {
            dateFormat = convertDateFormat(date);
        }
        const data = await getTimeMachineRunningInMonth(machine_id, dateFormat);
        res.json({
            data
        });
    } catch (e) {
        console.log(e);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/api/workshop2-date', async (req, res) => {
    try {
        let { from_date, to_date, exclude_date } = req.query;

        let dateFormat = new Date().toISOString().split('T')[0];
        let fromDate = dateFormat,
            toDate = dateFormat;

        if (from_date && from_date != '') {
            fromDate = convertDateFormat(from_date); // Giả sử hàm này convert 'dd/mm/yyyy' -> 'yyyy-mm-dd'
        }
        if (to_date && to_date != '') {
            toDate = convertDateFormat(to_date);
        }
        // Thêm log để kiểm tra giá trị nhận được
        // 2. Xử lý mảng exclude_date
        let excludeDates = []; // Mặc định là mảng rỗng

        if (exclude_date) {
            let dateStrings = [];

            if (typeof exclude_date === 'string') {
                dateStrings = exclude_date.split(',');
            } else if (Array.isArray(exclude_date)) {
                dateStrings = exclude_date;
            }

            excludeDates = dateStrings
                .filter((dateStr) => dateStr && dateStr.trim().length > 0)
                .map((dateStr) => convertDateFormat(dateStr.trim()));
        }
        const data = await getTimeWorkshop2RunningInDate(fromDate, toDate, excludeDates);

        res.json({
            data
        });
    } catch (e) {
        console.log(e);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/api/workshop2-month', async (req, res) => {
    try {
        let { date } = req.query;
        let dateFormat = new Date().toISOString().split('T')[0];
        if (date && date != '') {
            dateFormat = convertDateFormat(date);
        }
        const data = await getTimeWorkshop2RunningInMonth(dateFormat);
        res.json({
            data
        });
    } catch (e) {
        console.log(e);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/workshop-dashboard', authenticate, async (req, res, next) => {
    try {
        res.render('machine/workshop-dashboard.hbs');
    } catch (e) {
        console.log(e);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/workshop-heatmap', authenticate, async (req, res, next) => {
    try {
        res.render('machine/workshop-overview.hbs');
    } catch (e) {
        console.log(e);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/api/workshop-heatmap', authenticate, async (req, res, next) => {
    try {
        let { start_date, end_date } = req.query;

        const today = new Date().toISOString().split('T')[0];
        start_date = start_date ? convertDateFormat(start_date) : today;
        end_date = end_date ? convertDateFormat(end_date) : today;

        let data = await getWorkshopMachineRunTime(start_date, end_date);

        res.json({ data });
    } catch (e) {
        console.log(e);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/sensor-config', authenticate, async (req, res, next) => {
    try {
        res.render('machine/sensor-config.hbs');
    } catch (e) {
        console.log(e);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/api/sensor-config', authenticate, async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    try {
        let { page } = req.query;
        page = page || 1;
        const limit = 20; // Number of items per page
        const startIndex = (page - 1) * limit;
        const endIndex = page * limit;

        let data = await getListMachines();
        const total_pages = Math.ceil(data.length / limit);
        data = data.slice(startIndex, endIndex);

        res.json({ data, current_page: page, limit, total_pages });
    } catch (e) {
        console.log(e);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/api/sensor-config/excel', authenticate, async (req, res) => {
    let data = await getListMachines();
    await sendResponseExcelDownload(
        res,
        createWorkBookWS2MachineConfig(data),
        `Workshop2_MachineConfig.xlsx`
    );
});

router.post('/api/sensor-config', authenticate, async (req, res) => {
    try {
        const { sensor_id, machine_id, line, note } = req.body;
        console.log('POST sensor config', sensor_id, machine_id, line, note);
        if (!sensor_id || !machine_id || !line) {
            return res.status(400).json({ message: 'Missing data!' });
        }

        if (isNaN(machine_id)) {
            return res.status(400).json({ message: 'Machine ID is not valid!' });
        }

        if (isNaN(line)) {
            return res.status(400).json({ message: 'Line is not valid!' });
        }

        let config = await getConfigBySensorId(sensor_id);
        if (config.length > 0) {
            return res.status(409).json({ message: 'Sensor ID is exist!' });
        }

        let success = await createSensorConfig({
            sensor_id,
            machine_id,
            line,
            note
        });
        if (success) {
            return res.status(200).json({ message: 'Create Sensor Config successfully!' });
        }
        return res.status(400).json({ message: 'Create config Error' });
    } catch (e) {
        console.error(e);
        return res.status(400).json({ message: 'Bad request' });
    }
});

router.put('/api/sensor-config/:id', authenticate, async (req, res) => {
    try {
        const { id } = req.params;
        const { sensor_id, machine_id, line, note } = req.body;
        console.log('PUT sensor config', sensor_id, machine_id, line, note);
        if (!sensor_id || !machine_id || !line) {
            return res.status(400).json({ message: 'Missing data!' });
        }

        if (isNaN(machine_id)) {
            return res.status(400).json({ message: 'Machine ID is not valid!' });
        }

        if (isNaN(line)) {
            return res.status(400).json({ message: 'Line is not valid!' });
        }

        let success = await editSensorConfig({
            id,
            sensor_id,
            machine_id,
            line,
            note
        });
        if (success) {
            return res.status(200).json({ message: 'Edit Sensor Config successfully!' });
        }
        return res.status(400).json({ message: 'Edit config Error' });
    } catch (e) {
        console.error(e);
        return res.status(400).json({ message: 'Bad request' });
    }
});

router.delete('/api/sensor-config/:id', authenticate, async (req, res) => {
    const { id } = req.params;
    try {
        console.log('DELETE: ', id);
        let success = await deleteSensorConfig(id);
        if (success) {
            return res.status(200).json({ message: 'Deleted successfully' });
        }
        return res.status(400).json({ message: 'Delete failed' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Delete failed' });
    }
});

router.put('/api/sync-sensor-config', authenticate, async (req, res) => {
    try {
        let success = await syncMachinesConfig();
        if (success) {
            return res.status(200).json({ message: 'Sync config successfully' });
        }
        return res.status(400).json({ message: 'Sync config failed' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Sync config failed' });
    }
});

router.get('/api/check-sync-config', authenticate, async (req, res) => {
    try {
        let hasChange = await checkSyncConfig();
        return res.status(200).json({ has_change: hasChange });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Sync config failed' });
    }
});

router.get('/api/sensor-config/last-id', authenticate, async (req, res) => {
    try {
        const lastId = await getLastSensorIdInConfig();
        console.log('sensor-config/last-id', lastId);
        res.json({ lastSensorId: lastId });
    } catch (err) {
        console.error('Failed to get last sensor ID:', err);
        res.status(500).json({ message: 'Failed to get last sensor ID.' });
    }
});

function getCurrentDate() {
    return moment().format('YYYY-MM-DD');
}

function getCurrentTime() {
    return moment().format('YYYY-MM-DD HH:mm:ss');
}

// WebSocket route for machine data
router.ws('/socket/ws2', (ws, req) => {
    try {
        clients.add(ws);

        ws.on('close', () => {
            clients.delete(ws);
        });
        ws.on('error', () => clients.delete(ws));
    } catch (e) {
        console.error(e);
    }
});

// Function to fetch machine data
async function getMachineData() {
    try {
        const response = await axios.get(MACHINE_200_SERVER_URL + '/machine_data', {
            timeout: MACHINE_REQUEST_TIMEOUT_MS
        });
        if (response.status == 200) {
            const machineData = response.data;
            return machineData;
            // Do something with the machine data, such as broadcasting it to clients
        }
        return {};
    } catch (error) {
        //console.error('Error fetching machine data:', error);
        return {};
    }
}

function hasClientReady() {
    for (const client of clients) {
        if (client.readyState === 1) {
            return true;
        }
    }
    return false;
}

// Function to simulate and broadcast machine data
async function broadcastMachineData() {
    if (machineBroadcastInFlight) return;
    machineBroadcastInFlight = true;

    try {
        if (hasClientReady()) {
            const updated = await updateMachinesData();
            if (!updated) return;
            const data = JSON.stringify({
                machine_states: MACHINES_DATA,
                time_server: MACHINE_TIME_SERVER
            });

            for (const client of clients) {
                if (client.readyState === 1) {
                    if (
                        (Number(client.bufferedAmount) || 0) + Buffer.byteLength(data) >
                        MAX_WS_BUFFER_BYTES
                    ) {
                        client.terminate?.();
                        clients.delete(client);
                        continue;
                    }
                    try {
                        client.send(data);
                    } catch {
                        client.terminate?.();
                        clients.delete(client);
                    }
                } else if (client.readyState > 1) {
                    clients.delete(client);
                }
            }
        }
    } catch (error) {
        console.error('Error fetching machine data:', error);
    } finally {
        machineBroadcastInFlight = false;
    }
}

// Periodically broadcast data
const machineBroadcastTimer = setInterval(() => void broadcastMachineData(), DELAY_SEND_WS);
machineBroadcastTimer.unref?.();

export function stopMachineRealtimeService() {
    clearInterval(machineBroadcastTimer);
    machineInitializationStopped = true;
    if (machineInitRetryTimer) clearTimeout(machineInitRetryTimer);
    machineInitRetryTimer = null;
    for (const client of clients) {
        client.terminate?.();
    }
    clients.clear();
}

let MACHINES_DATA = [];
let MACHINE_TIME_SERVER;
let machineInitRetryTimer = null;
let machineInitWarningLogged = false;
let machineInitializationStopped = false;

// Do not hold up application startup while SQL Server is unavailable. Load the
// machine configuration in the background and retry until it is available.
async function initializeMachinesInBackground() {
    if (machineInitializationStopped) return;
    const initialized = await initMachines();
    if (machineInitializationStopped) return;
    if (initialized) {
        machineInitWarningLogged = false;
        if (machineInitRetryTimer) clearTimeout(machineInitRetryTimer);
        machineInitRetryTimer = null;
        return;
    }

    if (!machineInitWarningLogged) {
        console.warn('[machine] SQL configuration unavailable; retrying in 15 seconds.');
        machineInitWarningLogged = true;
    }
    machineInitRetryTimer = setTimeout(() => {
        machineInitRetryTimer = null;
        void initializeMachinesInBackground();
    }, MACHINE_INIT_RETRY_MS);
    machineInitRetryTimer.unref?.();
}

void initializeMachinesInBackground();

async function updateMachinesData() {
    const data = await getMachineData();
    if (!data || !data.machine_states) return false;

    // The sensor service has returned both an object keyed by sensor ID and
    // an array of state records. Normalize both forms before matching them.
    const states = Array.isArray(data.machine_states)
        ? data.machine_states
        : Object.entries(data.machine_states).map(([key, state]) => ({
              ...state,
              sensor_id: state?.sensor_id ?? key
          }));
    const statesBySensor = new Map();
    const statesByMachine = new Map();
    for (const state of states) {
        if (!state || typeof state !== 'object') continue;
        if (state.sensor_id != null) statesBySensor.set(String(state.sensor_id), state);
        if (state.machine_id != null) statesByMachine.set(String(state.machine_id), state);
    }

    MACHINE_TIME_SERVER = data.current_time || data.time_server || getCurrentTime();
    for (const machine of MACHINES_DATA) {
        const state = statesBySensor.get(String(machine.sensor_id)) ||
            statesByMachine.get(String(machine.machine_id));
        if (!state) continue;
        if (state.status != null) machine.status = String(state.status).toLowerCase();
        if (state.update_time) machine.update_time = state.update_time;
    }
    return true;
}

async function initMachines() {
    try {
        // get machines config from db
        let machinesConfig = [];
        machinesConfig = await getListMachines();
        if (!machinesConfig.length) return false;

        // init array machines data
        let machines = [];
        let currentTime = getCurrentTime();
        for (let i = 0; i < machinesConfig.length; i++) {
            machines.push({
                sensor_id: machinesConfig[i].sensor_id,
                machine_id: machinesConfig[i].machine_id,
                line: machinesConfig[i].line,
                status: 'disconnected',
                update_time: currentTime
            });
        }
        MACHINES_DATA = machines;
        return true;
    } catch (e) {
        return false;
    }
}

async function syncMachinesConfig() {
    let success1 = await initMachines();
    let success2 = await syncMachines200ServerConfig();
    return success1 && success2;
}

async function syncMachines200ServerConfig() {
    try {
        const response = await axios.put(
            MACHINE_200_SERVER_URL + '/sync_machine_config',
            undefined,
            { timeout: MACHINE_REQUEST_TIMEOUT_MS }
        );
        if (response.status == 200) {
            return true;
        }
        return false;
    } catch (error) {
        //console.error('Error fetching machine data:', error);
        return false;
    }
}

function simplify(config) {
    return config.map(({ sensor_id, machine_id, line }) => ({
        sensor_id,
        machine_id,
        line
    }));
}

function areConfigsEqual(a, b) {
    if (a.length !== b.length) return false;

    const sortAndStringify = (arr) =>
        JSON.stringify([...arr].sort((x, y) => x.sensor_id.localeCompare(y.sensor_id)));

    return sortAndStringify(simplify(a)) === sortAndStringify(simplify(b));
}

async function checkSyncConfig() {
    try {
        const currentConfig = await getListMachines(); // DB config
        const config1 = MACHINES_DATA;
        const data = await getMachineData();
        if (!data || !data.machine_states) return false;
        const config2 = Object.values(data.machine_states);

        const match1 = areConfigsEqual(currentConfig, config1);
        const match2 = areConfigsEqual(currentConfig, config2);

        console.log('checkSyncConfig', match1, match2);

        if (!match1 || !match2) {
            return true;
        }

        return false;
    } catch (error) {
        console.error('Error checking config sync:', error);
        return false;
    }
}

export default router;
