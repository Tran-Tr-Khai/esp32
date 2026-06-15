import express from 'express';
import expressWs from 'express-ws';

import { authenticate } from '../../middlewares/middleware.js';

export function createWaterRealtimeRoute({ realtimeService }) {
    const router = express.Router();
    expressWs(router);

    if (router.ws) {
        router.ws('/ws', async (client) => {
            const clientCount = realtimeService.addClient(client);
            console.log(`Client connected. Total: ${clientCount}`);

            await realtimeService.sendSnapshot(client);
            client.on('close', () => realtimeService.removeClient(client));
        });
    }

    router.get('/flowmeter_config', authenticate, (req, res) => {
        res.json(realtimeService.getConfigSnapshot());
    });

    router.get('/flowmeter_data', authenticate, async (req, res) => {
        try {
            const deviceStatuses = await realtimeService.getDeviceStatuses();
            res.json({
                ...realtimeService.getSnapshot(),
                device_statuses: deviceStatuses,
            });
        } catch (err) {
            console.error('Error fetching flowmeter data:', err);
            res.json(realtimeService.getSnapshot());
        }
    });

    return router;
}
