import express from 'express';
import http from 'http'; // 1. Thêm import này
import path from 'path';
import dotenv from 'dotenv';
import { expressEngine } from './utils/express_engine.js';
import rtspRelay from 'rtsp-relay';
import expressWs from 'express-ws';

import dashboardRoute from './routes/dashboard/index.route.js';
import popupPageRoute from './routes/popup/page.route.js';
import environmentApiRoute from './routes/environment/api.route.js';
import legacySolarApiRoute from './routes/solar/api.route.js';
import electricityApiRoute from './routes/api/electricity.route.js';
import solarApiRoute from './routes/api/solar.route.js';
import solarPageRoute from './routes/solar/page.route.js';
import sensorsRoute from './routes/sensors/index.route.js';
import cameraRoute from './routes/camera/index.route.js';
import accountRoute from './routes/account/index.route.js';
import machineRoute from './routes/machine/index.route.js';
import powermeterLegacyRoute, {
    powermeterRealtimeService
} from './routes/powermeter/index.route.js';
import powermeterPageRoute from './routes/powermeter/page.route.js';
import waterRoute, { waterRealtimeService } from './routes/water/index.route.js';
import boilerRoute from './routes/boiler/index.route.js';
import cmsRoute from './routes/cms/index.route.js';
import managementRoute from './routes/management/index.route.js';
import docsRoute from './routes/docs/index.route.js';
import { closeConnection } from './db.js';
import { sessionConfig } from './middlewares/middleware.js';
import { getTeams } from './models/docs.model.js';
import { getPopupRotationMs, popupPages } from './config/popup_pre.js';
import { createDeprecatedApiMiddleware } from './utils/deprecation-log.js';

dotenv.config();
const PORT = process.env.PORT || 10000;
const app = express();

// 2. Tạo server bằng http module (Chuẩn hơn cho WebSocket)
const server = http.createServer(app);

// 3. Khởi tạo express-ws trước
// Nó sẽ lắng nghe sự kiện upgrade trên server này
expressWs(app, server);

// 4. Khởi tạo rtsp-relay NHƯNG KHÔNG TRUYỀN 'server' VÀO
// Để tránh việc nó tranh giành sự kiện upgrade với express-ws.
// Hàm proxy vẫn sẽ hoạt động bình thường trong route.
const { proxy, scriptUrl } = rtspRelay(app); 

app.use(express.static('public'));
app.use('/', express.static(path.join(process.cwd(), 'public')));
app.use(express.json());

app.set('view engine', 'hbs');
app.engine("hbs", expressEngine);

// Session Configuration
app.use(sessionConfig);
app.use(async (req, res, next) => {
    if (req.session.user) {
        res.locals.user = req.session.user;
        try { res.locals.docTeams = await getTeams(); } catch (_) { res.locals.docTeams = []; }
    }
    res.locals.GOOGLE_SHEET_GID = process.env.GOOGLE_SHEET_GID || '';
    res.locals.isPopupPage = req.path === '/popup' || req.path.startsWith('/popup/');
    res.locals.popupPages = popupPages;
    res.locals.popupRotationMs = getPopupRotationMs(process.env.POPUP_ROTATION_SECONDS);
    next();
});

app.set('views', './views');

// Routes
app.use('/', dashboardRoute);
app.use('/api/electricity', electricityApiRoute);
app.use(
    '/powermeter/api/electricity',
    createDeprecatedApiMiddleware({
        legacyPath: '/powermeter/api/electricity/*',
        canonicalPath: '/api/electricity/*',
    }),
);
app.use('/powermeter/api/electricity', electricityApiRoute);
app.use('/api/solar', solarApiRoute);
app.use('/api/env', environmentApiRoute);
app.use(
    '/api/sol',
    createDeprecatedApiMiddleware({
        legacyPath: '/api/sol/*',
        canonicalPath: '/api/solar/*',
    }),
);
app.use('/api/sol', legacySolarApiRoute);
app.use('/popup', popupPageRoute);
app.use('/solar', solarPageRoute);
app.use('/sensors', sensorsRoute);

// Truyền proxy vào route camera như cũ
app.use('/camera', cameraRoute({ proxy, scriptUrl }));

app.use('/account', accountRoute);
app.use('/machine', machineRoute);
app.use('/powermeter', powermeterPageRoute);
app.use('/powermeter', powermeterLegacyRoute);
app.use('/water', waterRoute);
app.use('/boiler', boilerRoute);
app.use('/cms', cmsRoute);
app.use('/management', managementRoute);
app.use('/docs', docsRoute);
app.get('/mes', (req, res) => {
    res.render('mes');
});

// 5. Lắng nghe server (thay vì app.listen)
server.listen(PORT, () => {
    powermeterRealtimeService.start();
    waterRealtimeService.start();
    console.log("Server is Successfully Running on port " + PORT);
});

const shutdownServer = async () => {
    console.log('Đang nhận lệnh tắt server (Ctrl+C)...');

    // 1. CÀI ĐẶT BỘ ĐẾM NGƯỢC (QUAN TRỌNG NHẤT)
    // Nếu sau 5 giây mà các kết nối chưa đóng xong, bắt buộc tắt máy luôn.
    // Đây là thứ giúp bạn thoát khỏi tình trạng bấm Ctrl+C mà không ăn.
    const forceExitTimeout = setTimeout(() => {
        console.error('Server tắt quá lâu -> Kích hoạt chế độ cưỡng chế tắt (Force Exit)!');
        process.exit(1);
    }, 5000);

    try {
        console.log('Stopping Power Meter realtime service...');
        powermeterRealtimeService.stop();
        console.log('Stopping Water realtime service...');
        waterRealtimeService.stop();

        // 2. Đóng kết nối Database trước
        console.log('Đang đóng kết nối Database...');
        if (typeof closeConnection === 'function') {
             await closeConnection();
        }

        // 3. Đóng Server (Ngừng nhận request mới)
        console.log('Đang đóng HTTP/WebSocket Server...');
        server.close(() => {
            console.log('Server đã tắt.');
            clearTimeout(forceExitTimeout); // Hủy bộ đếm ngược vì đã tắt thành công
            process.exit(0);
        });

    } catch (err) {
        console.error('Có lỗi khi tắt server (nhưng vẫn sẽ tắt):', err.message);
        process.exit(1);
    }
};

// Xóa các trình lắng nghe cũ (để tránh lỗi MaxListenersExceeded)
process.removeAllListeners('SIGINT');
process.removeAllListeners('SIGTERM');

// Đăng ký sự kiện tắt
process.on('SIGINT', shutdownServer);  // Bắt sự kiện Ctrl + C
process.on('SIGTERM', shutdownServer); // Bắt lệnh kill
