import express from 'express';
var router = express.Router();
import expressWs from 'express-ws';
import { authenticate } from '../../middlewares/middleware.js';
import { WebSocketServer } from 'ws';
expressWs(router); // Enable WebSocket support on this router
import axios from 'axios';
import { createSensorConfig, deleteSensorConfig, editSensorConfig, getConfigByMachineId, getConfigBySensorId, getHoursMachineWorkingByStatus, getLastSensorIdInConfig, getListMachines, getTimeLineMachineWorking, getTimeMachineRunningInMonth, getTimeWorkshop2RunningInDate, getTimeWorkshop2RunningInMonth, getWorkshopMachineRunTime, getWorkshopReport } from '../../models/machine.model.js';
import moment from 'moment';
import { convertDateFormat, createWorkBookWorkshopReport, createWorkBookWS2MachineConfig, sendResponseExcelDownload } from '../../utils/helpers.js';

const DELAY_SEND_WS = 1000;
const clients = new Set();
const MACHINE_200_SERVER_URL = process.env.MACHINE_200_SERVER_URL;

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
    }
    catch (e) {
        console.log(e);
        res.status(500).json({ error: "Internal Server Error" });
    }
});

router.get('/workshop-report', authenticate, (req, res, next) => {
    try {
        res.render('machine/workshop_report.hbs');
    }
    catch (e) {
        console.log(e);
        res.status(500).json({ error: "Internal Server Error" });
    }
});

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
    }
    catch (e) {
        console.log(e);
        res.status(500).json({ error: "Internal Server Error" });
    }
});

router.get("/api/workshop-report/excel", async (req, res) => {
    let { start_date, end_date } = req.query;

    const today = new Date().toISOString().split('T')[0];
    start_date = start_date ? convertDateFormat(start_date) : today;
    end_date = end_date ? convertDateFormat(end_date) : today;

    let data = await getWorkshopReport(start_date, end_date);
    await sendResponseExcelDownload(res, createWorkBookWorkshopReport(data), `Workshop2_${start_date}_${end_date}.xlsx`);
});

router.get('/ws2', authenticate, async (req, res, next) => {
    try {
        let machines = MACHINES_DATA;
        res.render('machine/workshop2.hbs', {
            machines
        });
    }
    catch (e) {
        console.log(e);
        res.status(500).json({ error: "Internal Server Error" });
    }
});

router.get('/ws2-fullscreen', authenticate, async (req, res, next) => {
    try {
        let machines = MACHINES_DATA;
        res.render('machine/workshop_fullscreen.hbs', {
            machines,
            layout: false
        });
    }
    catch (e) {
        console.log(e);
        res.status(500).json({ error: "Internal Server Error" });
    }
});

export async function getMachineWorkingTimeByStatus(machineId, fromDate, toDate) {
    // Vì logic đã chuyển hết vào SP, hàm này giờ chỉ gọi SP
    // Không cần loop hay cộng trừ nhân chia gì cả
    try {
        const pool = await getConnection();
        const result = await pool.request()
            .input('MachineId', sql.VarChar, machineId)
            .input('FromDate', sql.Date, fromDate)
            .input('ToDate', sql.Date, toDate)
            .execute('sp_GetHoursMachineWorkingByStatus');
            
        // SP trả về 1 dòng duy nhất chứa tổng
        const row = result.recordset[0]; 

        return {
            percentRunning: row?.percent_running || 0,
            timeRunning: row?.total_running_hours || 0,
            timeStopped: row?.total_stopped_hours || 0,
            timeChangeOver: row?.total_changeover_hours || 0
        };

    } catch (e) {
        console.error(e);
        return { percentRunning: 0, timeRunning: 0, timeStopped: 0, timeChangeOver: 0 };
    }
}

router.get('/machine-dashboard/:machine_id', authenticate, async (req, res, next) => {
    try {
        const machine_id = req.params.machine_id;
        res.render('machine/machine_dashboard.hbs', { machine_id });
    }
    catch (e) {
        console.log(e);
        res.status(500).json({ error: "Internal Server Error" });
    }
});

router.get("/api/machine-dashboard", authenticate, async (req, res) => {
    try {
        let { machine_id, from_date, to_date } = req.query;
        let dateFormat = new Date().toISOString().split('T')[0];
        let fromDate = dateFormat, toDate = dateFormat;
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
    }
    catch (e) {
        console.log(e);
        res.status(500).json({ error: "Internal Server Error" });
    }
});

router.get("/api/machine-timeline", async (req, res) => {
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
    }
    catch (e) {
        console.log(e);
        res.status(500).json({ error: "Internal Server Error" });
    }
});

router.get("/api/machine-month", async (req, res) => {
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
    }
    catch (e) {
        console.log(e);
        res.status(500).json({ error: "Internal Server Error" });
    }
}); 

router.get("/api/workshop2-date", async (req, res) => {
    try {
        let { from_date, to_date, exclude_date } = req.query;

        let dateFormat = new Date().toISOString().split('T')[0];
        let fromDate = dateFormat, toDate = dateFormat;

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
                .filter(dateStr => dateStr && dateStr.trim().length > 0) 
                .map(dateStr => convertDateFormat(dateStr.trim()));
        }
        const data = await getTimeWorkshop2RunningInDate(fromDate, toDate, excludeDates);
        
        res.json({
            data
        });
    }
    catch (e) {
        console.log(e);
        res.status(500).json({ error: "Internal Server Error" });
    }
});

router.get("/api/workshop2-month", async (req, res) => {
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
    }
    catch (e) {
        console.log(e);
        res.status(500).json({ error: "Internal Server Error" });
    }
});

router.get('/workshop-dashboard', async (req, res, next) => {
    try {
        res.render('machine/workshop_dashboard.hbs');
    }
    catch (e) {
        console.log(e);
        res.status(500).json({ error: "Internal Server Error" });
    }
});

router.get('/workshop-heatmap', authenticate, async (req, res, next) => {
    try {
        res.render('machine/workshop_overview.hbs');
    }
    catch (e) {
        console.log(e);
        res.status(500).json({ error: "Internal Server Error" });
    }
});

router.get('/api/workshop-heatmap', async (req, res, next) => {
    try {
        let { start_date, end_date } = req.query;

        const today = new Date().toISOString().split('T')[0];
        start_date = start_date ? convertDateFormat(start_date) : today;
        end_date = end_date ? convertDateFormat(end_date) : today;

        let data = await getWorkshopMachineRunTime(start_date, end_date);

        res.json({ data });
    }
    catch (e) {
        console.log(e);
        res.status(500).json({ error: "Internal Server Error" });
    }
});

router.get('/sensor-config', authenticate, async (req, res, next) => {
    try {

        res.render('machine/sensor_config.hbs');
    }
    catch (e) {
        console.log(e);
        res.status(500).json({ error: "Internal Server Error" });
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
    }
    catch (e) {
        console.log(e);
        res.status(500).json({ error: "Internal Server Error" });
    }
});

router.get("/api/sensor-config/excel", authenticate, async (req, res) => {
    let data = await getListMachines();
    await sendResponseExcelDownload(res, createWorkBookWS2MachineConfig(data), `Workshop2_MachineConfig.xlsx`);
});

router.post('/api/sensor-config', authenticate, async (req, res) => {
    try {
        const { sensor_id, machine_id, line, note } = req.body;
        console.log("POST sensor config", sensor_id, machine_id, line, note);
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
    }
    catch (e) {
        console.error(e);
        return res.status(400).json({ message: "Bad request" });
    }
});

router.put('/api/sensor-config/:id', authenticate, async (req, res) => {
    try {
        const { id } = req.params;
        const { sensor_id, machine_id, line, note } = req.body;
        console.log("PUT sensor config", sensor_id, machine_id, line, note);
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
    }
    catch (e) {
        console.error(e);
        return res.status(400).json({ message: "Bad request" });
    }
});

router.delete('/api/sensor-config/:id', authenticate, async (req, res) => {
    const { id } = req.params;
    try {
        console.log("DELETE: ", id);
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
        console.log("sensor-config/last-id", lastId);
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
        console.log('WebSocket client connected');
        clients.add(ws);

        ws.on('close', () => {
            console.log('Client disconnected');
            clients.delete(ws);
        });
    }
    catch (e) {
        console.error(e);
    }
});

// Function to fetch machine data
async function getMachineData() {
    try {
        const response = await axios.get(MACHINE_200_SERVER_URL + "/machine_data");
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

async function broadcastMachineData() {
    try {
        if (hasClientReady()) {
            // Bước 1: Lấy dữ liệu (Chờ xong mới đi tiếp)
            // Lưu ý: Hàm này chỉ nên trả về true nếu TRẠNG THÁI MÁY thay đổi.
            // Đừng return true nếu chỉ có time_server thay đổi.
            const { hasChange, data } = await updateMachinesData(); 

            if (hasChange) {
                // TRƯỜNG HỢP 1: Có thay đổi trạng thái máy (Nặng)
                // Gửi full data
                const payload = JSON.stringify({ 
                    type: 'UPDATE',
                    machine_states: MACHINES_DATA, 
                    time_server: getCurrentTime() 
                });
                sendToClients(payload);
            } else {
                // TRƯỜNG HỢP 2: Không có thay đổi trạng thái (Nhẹ)
                // Chỉ gửi Heartbeat/Time để client biết server còn sống
                // Gói tin này cực nhẹ, không tốn băng thông
                const payload = JSON.stringify({ 
                    type: 'HEARTBEAT',
                    time_server: getCurrentTime() 
                });
                sendToClients(payload);
            }
        }
    } catch (error) {
        console.error('Error broadcast:', error.message);
    } finally {
        // Luôn đảm bảo vòng lặp bất tử và an toàn (Không bao giờ dồn request)
        setTimeout(broadcastMachineData, DELAY_SEND_WS);
    }
}

function sendToClients(msg) {
    for (const client of clients) {
        if (client.readyState === 1) client.send(msg);
    }
}

let MACHINES_DATA = [];
let MACHINE_TIME_SERVER = "1970-01-01 00:00:00";

async function updateMachinesData() {
    try {
        // 1. Gọi API lấy dữ liệu
        const data = await getMachineData();
        
        if (!data || Object.keys(data).length === 0 || !data.current_time) {
            return { hasChange: false };
        }

        // 2. --- RACE CONDITION CHECK (Dùng trực tiếp biến MACHINE_TIME_SERVER) ---
        // Chuyển đổi sang số (mili-giây) để so sánh
        const currentTimestamp = new Date(MACHINE_TIME_SERVER.replace(" ", "T")).getTime();
        const incomingTimestamp = new Date(data.current_time.replace(" ", "T")).getTime();

        // Nếu gói tin mới đến cũ hơn hoặc bằng thời gian server đang có -> VỨT BỎ
        if (incomingTimestamp <= currentTimestamp) {
            // console.warn("Bỏ qua dữ liệu cũ/trùng lặp");
            return { hasChange: false };
        }

        // Nếu dữ liệu mới hơn -> Cập nhật lại giờ Server
        MACHINE_TIME_SERVER = data.current_time; 

        // 3. --- LOGIC CẬP NHẬT TRẠNG THÁI ---
        let machinesRaw = data.machine_states;
        let hasChange = false;

        for (let i = 0; i < MACHINES_DATA.length; i++) {
            let sensor_id = MACHINES_DATA[i].sensor_id;
            
            if (machinesRaw[sensor_id]) {
                const newStatus = machinesRaw[sensor_id].status;
                const newUpdateTime = machinesRaw[sensor_id].update_time;

                if (MACHINES_DATA[i].status !== newStatus) {
                    MACHINES_DATA[i].status = newStatus;
                    hasChange = true;
                }
                
                MACHINES_DATA[i].update_time = newUpdateTime;
            }
        }

        return { hasChange: hasChange };

    } catch (e) {
        console.error("Error updating machines:", e.message);
        return { hasChange: false };
    }
}

async function initMachines() {
    try {
        console.log("Initializing Machines Config...");
        let machinesConfig = await getListMachines();
        let machines = [];
        let currentTime = getCurrentTime();
        
        for (let i = 0; i < machinesConfig.length; i++) {
            machines.push({
                sensor_id: machinesConfig[i].sensor_id,
                machine_id: machinesConfig[i].machine_id,
                line: machinesConfig[i].line,
                status: 'disconnected',
                update_time: currentTime,
            });
        }
        MACHINES_DATA = machines;
        console.log(`Initialized ${machines.length} machines.`);
        return true;
    }
    catch (e) {
        console.error("Init machines failed:", e);
        return false;
    }
}

// --- KHỞI ĐỘNG DỊCH VỤ GIÁM SÁT (Start Service) ---

async function startMachineMonitoring() {
    console.log("Starting Machine Monitoring Service...");
    let initialized = false;
    // Vòng lặp thử kết nối: Nếu DB lỗi, nó sẽ thử lại mãi mãi thay vì làm sập Server
    while (!initialized) {
        try {
            initialized = await initMachines(); // Thử khởi tạo
            
            if (!initialized) {
                console.warn("Init Machines failed (DB might be offline). Retrying in 5s...");
                // Chờ 5 giây trước khi thử lại (tránh spam CPU)
                await new Promise(resolve => setTimeout(resolve, 5000));
            }
        } catch (err) {
            console.error("Critical Error during init:", err);
            await new Promise(resolve => setTimeout(resolve, 5000));
        }
    }

    // Chỉ khi nào Init thành công (initialized = true) thì mới bắt đầu gửi WebSocket
    console.log("Service Ready. Starting Broadcast Loop.");
    broadcastMachineData();
}
startMachineMonitoring();

async function syncMachinesConfig() {
    let success1 = await initMachines();
    let success2 = await syncMachines200ServerConfig();
    return success1 && success2;
}

async function syncMachines200ServerConfig() {
    try {
        const response = await axios.put(MACHINE_200_SERVER_URL + "/sync_machine_config");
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
        const currentConfig = await getListMachines();  // DB config
        const config1 = MACHINES_DATA;
        const data = await getMachineData(); 
        if(!data || !data.machine_states) return false;
        const config2 = Object.values(data.machine_states);

        const match1 = areConfigsEqual(currentConfig, config1);
        const match2 = areConfigsEqual(currentConfig, config2);

        console.log("checkSyncConfig", match1, match2);

        if (!match1 || !match2) {
            return true;
        }

        return false;

    } catch (error) {
        console.error("Error checking config sync:", error);
        return false;
    }
}

export default router;