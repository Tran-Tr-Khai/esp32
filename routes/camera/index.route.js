import express from 'express';

import { authenticate, authorize, authenticateWebSocket } from '../../middlewares/middleware.js';
import {
    canAccessCamera,
    canAccessLayout,
    findCameraByIp,
    getCameraLayoutRoles,
    getCameraPage,
    getCameraStatuses,
    getCameraStreamUrl
} from '../../services/camera.service.js';

const CAMERA_PAGES = [
    { path: '/', layoutId: 'factory' },
    { path: '/workshop1', layoutId: 'workshop1' },
    { path: '/workshop2', layoutId: 'workshop2' },
    { path: '/workshop3', layoutId: 'workshop3' },
    { path: '/workshop4', layoutId: 'workshop4' }
];

export default function cameraRouter({ proxy }) {
    const router = express.Router();

    router.use((req, res, next) => {
        if (req.method === 'GET') {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
        }
        next();
    });

    for (const page of CAMERA_PAGES) {
        router.get(
            page.path,
            authenticate,
            authorize(getCameraLayoutRoles(page.layoutId)),
            (req, res) => {
                res.render('camera/index', {
                    dashboardModals: true,
                    cameraPage: getCameraPage(page.layoutId, req.user.role)
                });
            }
        );
    }

    router.get('/status', authenticate, async (req, res) => {
        const layoutId = String(req.query.layout || 'factory');

        try {
            if (!canAccessLayout(layoutId, req.user.role)) {
                return res.sendStatus(403);
            }

            return res.json(await getCameraStatuses(layoutId, { role: req.user.role }));
        } catch (error) {
            if (error.message.startsWith('Unknown camera layout:')) {
                return res.status(400).json({ error: 'Unknown camera layout' });
            }
            return res.sendStatus(500);
        }
    });

    router.ws('/stream/:cameraIP', (ws, req) => {
        authenticateWebSocket(ws, req, () => {
            const camera = findCameraByIp(req.params.cameraIP);
            if (!camera) {
                ws.close(1008, 'Unknown camera');
                return;
            }

            if (!canAccessCamera(camera, req.user?.role)) {
                ws.close(4003, 'Unauthorized camera');
                return;
            }

            const url = getCameraStreamUrl(camera.ip);
            if (!url) {
                ws.close(1011, 'Camera stream is not configured');
                return;
            }

            proxy({
                url,
                transport: 'tcp',
                additionalFlags: ['-q', '1']
            })(ws);
        });
    });

    return router;
}
