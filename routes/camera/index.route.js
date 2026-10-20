import express from 'express';

import { authenticate, authorize, authenticateWebSocket } from '../../middlewares/middleware.js';
import dotenv from 'dotenv';
import ping from 'ping';

dotenv.config();

const RTSP_USER = process.env.RTSP_USER || '';
const RTSP_PASS = encodeURIComponent(process.env.RTSP_PASS || '');

const NEW_RTSP_USER = process.env.NEW_RTSP_USER || RTSP_USER;
const NEW_RTSP_PASS = encodeURIComponent(process.env.NEW_RTSP_PASS || process.env.RTSP_PASS || '');
const COMMON_RTSP_PATH = process.env.CAMERA_RTSP_PATH || '/Streaming/Channels/101';
const CAMERA_IP_PREFIX = process.env.CAMERA_IP_PREFIX || '192.168.10.';
const CAMERA_ROLES = new Set(['ADMIN', 'USER1', 'USER2', 'USER3', 'USER4', 'SECURITY', 'SYSADMIN']);
const SYSADMIN_ONLY_CAMERAS = new Set([
    '192.168.10.185',
    '192.168.10.184',
    '192.168.10.124',
    '192.168.10.188',
    '192.168.10.132'
]);

const CAMERA_STREAM_OVERRIDES = {
    '192.168.10.191': {
        user: NEW_RTSP_USER,
        pass: NEW_RTSP_PASS
    },
    '192.168.10.192': {
        user: NEW_RTSP_USER,
        pass: NEW_RTSP_PASS
    },
    '192.168.10.193': {
        user: NEW_RTSP_USER,
        pass: NEW_RTSP_PASS
    },
    '192.168.10.195': {
        user: NEW_RTSP_USER,
        pass: NEW_RTSP_PASS
    }
};

function getCameraCredentials(cameraIP) {
    const override = CAMERA_STREAM_OVERRIDES[cameraIP];

    return {
        user: override?.user ?? RTSP_USER,
        pass: override?.pass ?? RTSP_PASS,
        path: override?.path ?? COMMON_RTSP_PATH
    };
}

function isAllowedCameraIp(value) {
    const text = String(value);
    const parts = text.split('.');
    return (
        text.startsWith(CAMERA_IP_PREFIX) &&
        parts.length === 4 &&
        parts.every((part) => {
            if (!/^\d{1,3}$/.test(part)) return false;
            const number = Number(part);
            return number >= 0 && number <= 255 && String(number) === part;
        })
    );
}

export default function cameraRouter({ proxy }) {
    var router = express.Router();

    router.use((req, res, next) => {
        // This middleware only targets GET requests, which are used for rendering pages.
        // It will ignore your POST and WebSocket endpoints.
        if (req.method === 'GET') {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
        }
        next();
    });

    router.get('/', authenticate, authorize(['ADMIN', 'SYSADMIN']), (req, res, next) => {
        res.render('camera');
    });

    router.get(
        '/workshop1',
        authenticate,
        authorize(['ADMIN', 'USER1', 'SYSADMIN']),
        (req, res, next) => {
            res.render('camera/workshop1.hbs');
        }
    );

    router.get(
        '/workshop2',
        authenticate,
        authorize(['ADMIN', 'USER2', 'SYSADMIN']),
        (req, res, next) => {
            res.render('camera/workshop2.hbs');
        }
    );

    router.get(
        '/workshop3',
        authenticate,
        authorize(['ADMIN', 'USER3', 'SYSADMIN']),
        (req, res, next) => {
            res.render('camera/workshop3.hbs');
        }
    );

    router.get(
        '/workshop4',
        authenticate,
        authorize(['ADMIN', 'USER4', 'SYSADMIN']),
        (req, res, next) => {
            res.render('camera/workshop4.hbs');
        }
    );

    router.ws('/stream/:cameraIP', (ws, req) => {
        authenticateWebSocket(ws, req, () => {
            const cameraIP = req.params.cameraIP;
            if (!authorizeCameraWebSocket(ws, req.user, cameraIP)) return;
            if (!isAllowedCameraIp(cameraIP)) {
                ws.close(1008, 'Invalid camera address');
                return;
            }
            console.log(`Starting stream for: ${cameraIP}`);

            const credentials = getCameraCredentials(cameraIP);
            const streamPath = credentials.path.startsWith('/')
                ? credentials.path
                : `/${credentials.path}`;

            return proxy({
                url: `rtsp://${credentials.user}:${credentials.pass}@${cameraIP}${streamPath}`,
                transport: 'tcp',
                additionalFlags: ['-q', '1']
            })(ws);
        });
    });

    function authorizeCameraWebSocket(ws, user, cameraIP) {
        if (!CAMERA_ROLES.has(user?.role)) {
            ws.close(4003, 'Unauthorized role');
            return false;
        }
        if (SYSADMIN_ONLY_CAMERAS.has(cameraIP) && user.role !== 'SYSADMIN') {
            ws.close(4003, 'Only SYSADMIN allowed for this camera');
            return false;
        }
        return true;
    }

    async function checkPing(ip) {
        try {
            const res = await ping.promise.probe(ip, { timeout: 2 });
            return res.alive ? 'Online' : 'Offline';
        } catch (error) {
            return 'Offline';
        }
    }

    // Route to check multiple IPs
    router.post('/check-ping', async (req, res) => {
        const ipAddresses = req.body; // Expecting an array of IPs from the request body

        if (!Array.isArray(ipAddresses)) {
            return res.status(400).json({ error: 'Invalid input, expected an array of IPs.' });
        }

        try {
            // Use Promise.all() to check all IPs concurrently
            const result = await Promise.all(
                ipAddresses.map(async (ip) => ({
                    ip,
                    status: await checkPing(ip)
                }))
            );

            return res.json(result);
        } catch (error) {
            return res.status(500).json({ error: 'Internal Server Error', details: error.message });
        }
    });

    return router;
}
