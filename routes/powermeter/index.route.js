import express from 'express';
import expressWs from 'express-ws';
import axios from 'axios';
import cors from 'cors'; // Khuyên dùng để tránh lỗi CORS khi frontend gọi
import dotenv from 'dotenv';

dotenv.config();

const router = express.Router();
expressWs(router); // Kích hoạt WebSocket

// CẤU HÌNH LIÊN KẾT VỚI PYTHON SERVER
const PYTHON_API_URL = process.env.PYTHON_API_URL || 'http://localhost:5001';
const POLL_INTERVAL_MS = parseInt(process.env.POLL_INTERVAL_MS || '2000', 10);

// BỘ NHỚ CACHE (In-memory store)
// Node.js chỉ giữ bản sao dữ liệu mới nhất để phục vụ hiển thị
let systemState = {
    powermeter_config: {}, // Cấu hình tĩnh (Tên máy, vị trí...)
    powermeter_data: {},   // Dữ liệu động (V, A, W...)
    last_updated: null
};

/**
 * 1. Khởi tạo hệ thống: Lấy cấu hình máy từ Python
 * Node.js không cần chọc DB, nó hỏi Python: "Có bao nhiêu máy?"
 */
async function syncConfigFromPython() {
    try {
        console.log(`[Startup] Fetching config from Python (${PYTHON_API_URL})...`);
        const resp = await axios.get(`${PYTHON_API_URL}/powermeter_config`, { timeout: 5000 });
        if (resp.data && resp.data.powermeter_config) {
            systemState.powermeter_config = resp.data.powermeter_config;
            console.log(`[Startup] Config synced: ${Object.keys(systemState.powermeter_config).length} meters.`);
        }
    } catch (e) {
        console.error('[Startup] Failed to sync config from Python. Is Python running?', e.message);
        // Thử lại sau 5 giây nếu thất bại
        setTimeout(syncConfigFromPython, 5000);
    }
}

/**
 * 2. Vòng lặp Polling: Lấy dữ liệu realtime từ Python
 */
async function pollDataFromPython() {
    try {
        const resp = await axios.get(`${PYTHON_API_URL}/powermeter_data`, { timeout: 2000 });
        if (resp.data && resp.data.powermeter_states) {
            systemState.powermeter_data = resp.data.powermeter_states;
            systemState.last_updated = new Date().toISOString();
            
            // Broadcast ngay lập tức cho các client đang xem
            broadcastToClients('powermeter_update', {
                current_time: systemState.last_updated,
                powermeter_states: systemState.powermeter_data
            });
        }
    } catch (e) {
        // Lỗi timeout hoặc Python chết thì chỉ log nhẹ, không crash app
        // console.warn('Polling miss:', e.message);
    }
}

// Bắt đầu vòng lặp polling
setInterval(pollDataFromPython, POLL_INTERVAL_MS);

/**
 * 3. Quản lý WebSocket
 */
const wsClients = new Set();

function broadcastToClients(type, payload) {
    if (wsClients.size === 0) return; // Không có ai xem thì không cần gửi
    const msg = JSON.stringify({ type, payload });
    for (const ws of wsClients) {
        if (ws.readyState === ws.OPEN) {
            ws.send(msg);
        }
    }
}

if (router.ws) {
    router.ws('/ws', (ws, req) => {
        wsClients.add(ws);
        console.log(`Client connected. Total: ${wsClients.size}`);
        
        // Khi mới connect, gửi ngay dữ liệu hiện có (để giao diện không bị trắng chờ 2s)
        ws.send(JSON.stringify({
            type: 'powermeter_update',
            payload: {
                current_time: systemState.last_updated,
                powermeter_states: systemState.powermeter_data
            }
        }));

        ws.on('close', () => wsClients.delete(ws));
    });
}

// --- CÁC API ENDPOINT CHO FRONTEND (Lấy từ RAM, cực nhanh) ---

// Disable cache
router.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

// Trang chủ
router.get('/', (req, res) => {
    res.render('powermeter/index'); // Giả sử bạn dùng view engine
});

// API lấy dữ liệu realtime (cho Frontend polling nếu không dùng WS)
router.get('/powermeter_data', (req, res) => {
    res.json({
        current_time: systemState.last_updated,
        powermeter_states: systemState.powermeter_data
    });
});

// API lấy config (Proxy từ RAM nodejs, không cần gọi lại Python)
router.get('/powermeter_config', (req, res) => {
    res.json({ powermeter_config: systemState.powermeter_config });
});

// --- QUAN TRỌNG: KHỞI ĐỘNG ---
// Chạy hàm đồng bộ config khi server start
syncConfigFromPython();

export default router;