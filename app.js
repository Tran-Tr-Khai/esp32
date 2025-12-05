import express from 'express';
import http from 'http'; // 1. Thêm import này
import path from 'path';
import dotenv from 'dotenv';
import { expressEngine } from './utils/express_engine.js';
import rtspRelay from 'rtsp-relay';
import expressWs from 'express-ws';

import dashboardRoute from './routes/dashboard/index.route.js';
import sensorsRoute from './routes/sensors/index.route.js';
import cameraRoute from './routes/camera/index.route.js';
import accountRoute from './routes/account/index.route.js';
import machineRoute from './routes/machine/index.route.js';
import powermeterRoute from './routes/powermeter/index.route.js';
import waterRoute from './routes/water/index.route.js';
import { closeConnection } from './db.js';
import { sessionConfig } from './middlewares/middleware.js';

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
app.use((req, res, next) => {
    if (req.session.user) {
        res.locals.user = req.session.user;
    }
    next();
});

app.set('views', './views');

// Routes
app.use('/', dashboardRoute);
app.use('/sensors', sensorsRoute);

// Truyền proxy vào route camera như cũ
app.use('/camera', cameraRoute({ proxy, scriptUrl }));

app.use('/account', accountRoute);
app.use('/machine', machineRoute);
app.use('/powermeter', powermeterRoute);
app.use('/water', waterRoute);

app.get('/mes', (req, res) => {
    res.render('mes', { layout: false });
});

// 5. Lắng nghe server (thay vì app.listen)
server.listen(PORT, () => {
    console.log("Server is Successfully Running on port " + PORT);
});

// Xử lý tắt server gọn gàng
process.on('SIGINT', async () => {
    console.log("Shutting down gracefully...");
    await closeConnection();
    server.close(() => {
        process.exit(0);
    });
});