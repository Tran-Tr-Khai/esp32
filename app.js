import express from 'express';
import http from 'http';
import path from 'path';
import dotenv from 'dotenv';
import { expressEngine } from './utils/express-engine.js';
import expressWs from 'express-ws';
import { createRtspRelay } from './utils/rtsp-relay.js';
import {
    createStartupLogger,
    registerShutdown,
    requestTimingMiddleware,
    startResourceMonitor
} from './utils/process-lifecycle.js';

import environmentRoute from './routes/environment/index.route.js';
import popupPageRoute from './routes/popup/index.route.js';
import solarRoute from './routes/solar/index.route.js';
import cameraRoute from './routes/camera/index.route.js';
import accountRoute from './routes/account/index.route.js';
import machineRoute from './routes/machine/index.route.js';
import { bridgeMachineWebSocket } from './routes/machine/machine.collector.js';
import tenterRoute from './routes/tenter/index.route.js';
import { bridgeTenterWebSocket } from './routes/tenter/tenter.collector.js';
import electricityRoute from './routes/electricity/index.route.js';
import { bridgePowerMeterWebSocket } from './routes/electricity/electricity.collector.js';
import waterRoute from './routes/water/index.route.js';
import {
    bridgeFlowMeterWebSocket,
    bridgeWaterAlarmWebSocket
} from './routes/water/water.collector.js';
import boilerRoute from './routes/boiler/index.route.js';
import managementRoute from './routes/management/index.route.js';
import notesRoute from './routes/notes/index.route.js';
import erpmroRoute from './routes/erpmro/index.route.js';
import { closePostgres } from './utils/postgres.js';
import mesRouter from './routes/mes/index.route.js';
import { sessionConfig } from './middlewares/middleware.js';
import { getPopupRotationMs, popupPages } from './public/js/features/popup/popup-config.js';

dotenv.config();
const startupDiagnostics = process.env.STARTUP_DIAGNOSTICS === 'true';
const logStartupStep = createStartupLogger(startupDiagnostics);
logStartupStep('environment loaded');
const PORT = process.env.PORT || 10000;
const app = express();

const server = http.createServer(app);

const webSockets = expressWs(app, server).getWss();
logStartupStep('Express and WebSocket initialized');

const rtspRelay = createRtspRelay();
logStartupStep('RTSP relay initialized');
const resourceMonitor = startResourceMonitor(rtspRelay);

// The deployment keeps MES documents under public. Serve them only via the authenticated router.
const servePublic = express.static(path.join(process.cwd(), 'public'));
app.use((req, res, next) => {
    let pathname;
    try {
        pathname = decodeURIComponent(req.path);
    } catch {
        return res.sendStatus(400);
    }
    const normalized = path.posix.resolve('/', pathname.replaceAll('\\', '/'));
    if (/^\/MES PNS[. ]*(\/|$)/i.test(normalized)) return res.sendStatus(404);
    return servePublic(req, res, next);
});
app.use(express.json({ limit: '1mb' }));
const requestTiming = requestTimingMiddleware(startupDiagnostics);
if (requestTiming) app.use(requestTiming);

app.set('view engine', 'hbs');
app.engine('hbs', expressEngine);
logStartupStep('middleware and view engine configured');

// Session Configuration
app.set('trust proxy', process.env.TRUST_PROXY === 'true');
app.use(sessionConfig);

// Nginx uses this endpoint to authorize realtime WebSocket upgrades.
app.get('/internal/auth/session', (req, res) => {
    res.sendStatus(req.session.user ? 204 : 401);
});

function getSidebarNavigation(pathname) {
    const currentPath = pathname.replace(/\/+$/, '') || '/';
    const isWithin = (basePath) => currentPath === basePath || currentPath.startsWith(`${basePath}/`);
    const isPath = (expectedPath) => currentPath === expectedPath;

    return {
        environment: isWithin('/environment'),
        machine: isWithin('/machine') || isPath('/tenter-realtime'),
        machineWeaving: isPath('/machine/weaving'),
        machineTenter: isPath('/tenter-realtime'),
        mes: isWithin('/mes'),
        solar: isWithin('/solar'),
        electricity: isWithin('/electricity'),
        water: isWithin('/water'),
        waterDiagram: isPath('/water') || isPath('/water/report'),
        waterAlarm:
            isWithin('/water/alarm') ||
            isPath('/water/alarm2100') ||
            isPath('/water/alarm2700'),
        management: isWithin('/management'),
        managementEnergyKpi: isPath('/management/energy-kpi'),
        managementMaintenancePlan: isPath('/management/maintenance-plan'),
        managementMachineRepair: isPath('/management/machine-repair'),
        managementPns2: isPath('/management/pns2'),
        managementMaintenanceBom: isPath('/management/maintenance-bom'),
        managementPcAssets: isPath('/management/pc-assets'),
        camera: isWithin('/camera'),
        cameraFactory: isPath('/camera'),
        cameraWorkshop1: isPath('/camera/workshop1'),
        cameraWorkshop2: isPath('/camera/workshop2'),
        cameraWorkshop3: isPath('/camera/workshop3'),
        cameraWorkshop4: isPath('/camera/workshop4'),
        popup: isWithin('/popup'),
        popupEnvironment: isPath('/popup/env'),
        popupSolar: isPath('/popup/sol'),
        popupWater: isPath('/popup/water'),
        popupElectricity: isPath('/popup/electric'),
        popupElectricityReport: isPath('/popup/electric-report'),
        notes: isWithin('/notes'),
        maintenance: isWithin('/maintenance')
    };
}

app.use(async (req, res, next) => {
    if (req.session.user) res.locals.user = req.session.user;
    res.locals.GOOGLE_SHEET_GID = process.env.GOOGLE_SHEET_GID || '';
    res.locals.isPopupPage = req.path === '/popup' || req.path.startsWith('/popup/');
    res.locals.sidebarNavigation = getSidebarNavigation(req.path);
    res.locals.managementNavAvailability = {
        maintenancePlan: Boolean(process.env.GOOGLE_SHEET_ID3?.trim()),
        machineRepair: Boolean(process.env.GOOGLE_SHEET_ID4?.trim()),
        pns2: Boolean(process.env.GOOGLE_SHEET_ID5?.trim()),
        maintenanceBom: Boolean(process.env.GOOGLE_DRIVE_FOLDER_ID?.trim())
    };
    res.locals.popupPages = popupPages;
    res.locals.popupRotationMs = getPopupRotationMs(process.env.POPUP_ROTATION_SECONDS);
    next();
});

app.set('views', './views');

app.get('/', (req, res) => {
    res.redirect('/environment');
});

// Routes
app.use('/environment', environmentRoute());
app.use('/solar', solarRoute);
app.use('/popup', popupPageRoute);
app.use('/camera', cameraRoute({ proxy: rtspRelay.proxy }));

app.use('/account', accountRoute);
app.use('/machine', machineRoute);
app.use('/tenter-realtime', tenterRoute);
app.use('/electricity', electricityRoute);
app.use('/water', waterRoute);
app.use('/boiler', boilerRoute);
app.use('/management', managementRoute);
app.use('/notes', notesRoute);
app.use('/materials', (_req, res) => res.redirect(301, '/maintenance/parts'));
app.use('/docs', (_req, res) => res.redirect(301, '/maintenance/documents'));
app.use('/planning', (_req, res) => res.redirect(301, '/maintenance'));
app.use('/maintenance-projects', (_req, res) => res.redirect(301, '/maintenance'));
app.use('/maintenance', erpmroRoute);

// Realtime collector bridges used by the dashboard pages.
app.ws('/ws/machine-status', bridgeMachineWebSocket);
app.ws('/ws/tenter-status', bridgeTenterWebSocket);
app.ws('/ws/power-status', bridgePowerMeterWebSocket);
app.ws('/water/ws/flow', bridgeFlowMeterWebSocket);
app.ws('/water/ws/alarm', bridgeWaterAlarmWebSocket);

app.use('/mes', mesRouter);
logStartupStep('routes mounted');

server.listen(PORT, () => {
    console.log('Server is Successfully Running on port ' + PORT);
    logStartupStep(`server listening on port ${PORT}`);
});

registerShutdown({
    server,
    webSockets,
    relay: rtspRelay,
    monitor: resourceMonitor,
    closeDatabase: closePostgres
});
