import express from 'express';
import http from 'http'; // 1. Thêm import này
import path from 'path';
import dotenv from 'dotenv';
import { expressEngine } from './utils/express-engine.js';
import expressWs from 'express-ws';
import { createRtspRelay } from './utils/rtsp-relay.js';

import environmentRoute from './routes/environment/index.route.js';
import popupPageRoute from './routes/popup/index.route.js';
import solarRoute from './routes/solar/index.route.js';
import cameraRoute from './routes/camera/index.route.js';
import accountRoute from './routes/account/index.route.js';
import machineRoute from './routes/machine/index.route.js';
import electricityRoute, { powermeterRealtimeService } from './routes/electricity/index.route.js';
import waterRoute, { waterRealtimeService } from './routes/water/index.route.js';
import boilerRoute from './routes/boiler/index.route.js';
import managementRoute from './routes/management/index.route.js';
import docsRoute, { stopDocsSchemaRetry } from './routes/docs/index.route.js';
import materialsRoute from './routes/materials/index.route.js';
import { closeConnection, closeConnection2 } from './db.js';
import { closePostgres } from './utils/postgres.js';
import { closeSessionStore, sessionConfig } from './middlewares/middleware.js';
import { getTeams } from './models/docs.model.js';
import { getPopupRotationMs, popupPages } from './public/js/features/popup/popup-config.js';

dotenv.config();
const PORT = process.env.PORT || 10000;
const app = express();

// 2. Tạo server bằng http module (Chuẩn hơn cho WebSocket)
const server = http.createServer(app);

// 3. Khởi tạo express-ws trước
// Nó sẽ lắng nghe sự kiện upgrade trên server này
expressWs(app, server);

// The relay owns FFmpeg lifecycle and enforces WebSocket backpressure limits.
const rtspRelay = createRtspRelay();
const RESOURCE_MONITOR_INTERVAL_MS = Number.parseInt(
    process.env.RESOURCE_MONITOR_INTERVAL_MS || '0',
    10
);
const resourceMonitor = RESOURCE_MONITOR_INTERVAL_MS > 0 ? setInterval(
    () => {
        const memory = process.memoryUsage();
        const relay = rtspRelay.getStats();
        const toMb = (bytes) => Math.round(bytes / 1024 / 1024);

        console.log('[RESOURCE]', {
            pid: process.pid,
            rssMB: toMb(memory.rss),
            heapUsedMB: toMb(memory.heapUsed),
            externalMB: toMb(memory.external),
            arrayBuffersMB: toMb(memory.arrayBuffers || 0),
            rtspStreams: relay.streams,
            rtspClients: relay.clients,
            rtspBufferedMB: toMb(relay.bufferedBytes)
        });
    },
    RESOURCE_MONITOR_INTERVAL_MS
) : null;
resourceMonitor?.unref?.();

app.use(express.static('public'));
app.use('/', express.static(path.join(process.cwd(), 'public')));
app.use(express.json());

app.set('view engine', 'hbs');
app.engine('hbs', expressEngine);

// Session Configuration
app.use(sessionConfig);
app.use(async (req, res, next) => {
    if (req.session.user) {
        res.locals.user = req.session.user;
        try {
            res.locals.docTeams = await getTeams();
        } catch (_) {
            res.locals.docTeams = [];
        }
    }
    res.locals.GOOGLE_SHEET_GID = process.env.GOOGLE_SHEET_GID || '';
    res.locals.isPopupPage = req.path === '/popup' || req.path.startsWith('/popup/');
    res.locals.popupPages = popupPages;
    res.locals.popupRotationMs = getPopupRotationMs(process.env.POPUP_ROTATION_SECONDS);
    next();
});

// Nginx uses this internal endpoint to authorize direct machine WebSocket upgrades.
app.get('/internal/auth/machine-websocket', (req, res) => {
    res.sendStatus(req.session.user ? 204 : 401);
});

app.set('views', './views');

app.get('/', (req, res) => {
    res.redirect('/environment');
});

// Routes
app.use('/environment', environmentRoute);
app.use('/solar', solarRoute);
app.use('/popup', popupPageRoute);
// Truyền proxy vào route camera như cũ
app.use('/camera', cameraRoute({ proxy: rtspRelay.proxy }));

app.use('/account', accountRoute);
app.use('/machine', machineRoute);
app.use('/electricity', electricityRoute);
app.use('/water', waterRoute);
app.use('/boiler', boilerRoute);
app.use('/management', managementRoute);
app.use('/docs', docsRoute);
app.use('/materials', materialsRoute);
app.get('/mes', (req, res) => {
    res.render('mes');
});

// 5. Lắng nghe server (thay vì app.listen)
server.listen(PORT, () => {
    powermeterRealtimeService.start();
    waterRealtimeService.start();
    console.log('Server is Successfully Running on port ' + PORT);
});

let isShuttingDown = false;
const shutdownServer = async () => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log('Đang nhận lệnh tắt server (Ctrl+C)...');

    // 1. CÀI ĐẶT BỘ ĐẾM NGƯỢC (QUAN TRỌNG NHẤT)
    // Nếu sau 5 giây mà các kết nối chưa đóng xong, bắt buộc tắt máy luôn.
    // Đây là thứ giúp bạn thoát khỏi tình trạng bấm Ctrl+C mà không ăn.
    const forceExitTimeout = setTimeout(() => {
        console.error('Server tắt quá lâu -> Kích hoạt chế độ cưỡng chế tắt (Force Exit)!');
        process.exit(1);
    }, 10_000);

    try {
        const serverClosed = new Promise((resolve) => {
            server.close(resolve);
        });

        console.log('Stopping Power Meter realtime service...');
        powermeterRealtimeService.stop();
        console.log('Stopping Water realtime service...');
        waterRealtimeService.stop();
        stopDocsSchemaRetry();
        if (resourceMonitor) clearInterval(resourceMonitor);
        closeSessionStore();
        rtspRelay.closeAll();

        // 2. Đóng kết nối Database trước
        console.log('Đang đóng kết nối Database...');
        await Promise.allSettled([closeConnection(), closeConnection2(), closePostgres()]);

        // 3. Chờ các kết nối HTTP/WebSocket đã được yêu cầu đóng hoàn tất.
        console.log('Đang đóng HTTP/WebSocket Server...');
        await serverClosed;
        console.log('Server đã tắt.');
        clearTimeout(forceExitTimeout);
        process.exit(0);
    } catch (err) {
        console.error('Có lỗi khi tắt server (nhưng vẫn sẽ tắt):', err.message);
        process.exit(1);
    }
};

// Xóa các trình lắng nghe cũ (để tránh lỗi MaxListenersExceeded)
process.removeAllListeners('SIGINT');
process.removeAllListeners('SIGTERM');

// Đăng ký sự kiện tắt
process.on('SIGINT', shutdownServer); // Bắt sự kiện Ctrl + C
process.on('SIGTERM', shutdownServer); // Bắt lệnh kill
