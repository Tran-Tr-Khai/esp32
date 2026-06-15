import express from 'express';
import expressWs from 'express-ws';

import { authenticate } from '../../middlewares/middleware.js';

export function createPowerMeterRealtimeRoute({ realtimeService, evnEnergyProvider }) {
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

    router.get('/powermeter_data', authenticate, async (req, res) => {
        try {
            const evnEnergy = await evnEnergyProvider();
            const deviceStatuses = await realtimeService.getDeviceStatuses();
            res.json({
                ...realtimeService.getSnapshot(),
                evn_energy: evnEnergy,
                device_statuses: deviceStatuses
            });
        } catch (error) {
            console.error('Error fetching data:', error);
            res.json(realtimeService.getSnapshot());
        }
    });

    router.get('/api/powermeter_data', authenticate, async (req, res) => {
        try {
            const evnEnergy = await evnEnergyProvider();
            const deviceStatuses = await realtimeService.getDeviceStatuses();
            res.json({
                ...realtimeService.getSnapshot(),
                evn_energy: evnEnergy,
                device_statuses: deviceStatuses
            });
        } catch (error) {
            console.error('Error fetching data:', error);
            res.json(realtimeService.getSnapshot());
        }
    });

    router.get('/powermeter_config', authenticate, (req, res) => {
        res.json(realtimeService.getConfigSnapshot());
    });

    router.get('/api/powermeter_config', authenticate, (req, res) => {
        res.json(realtimeService.getConfigSnapshot());
    });

    return router;
}
