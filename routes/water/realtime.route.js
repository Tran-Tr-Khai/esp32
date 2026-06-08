import express from 'express';
import expressWs from 'express-ws';
import axios from 'axios';
import dotenv from 'dotenv';

import { authenticate } from '../../middlewares/middleware.js';
import { getFlowMeterStatuses } from '../../models/fm.model.js';

dotenv.config();

const router = express.Router();
expressWs(router);

const PYTHON_API_URL = process.env.PYTHON_API_URL;
const POLL_INTERVAL_MS = parseInt(process.env.POLL_INTERVAL_MS, 10);

const systemState = {
    flowmeter_config: {},
    flow_data: {},
    last_updated: null,
};

const wsClients = new Set();

function broadcastToClients(type, payload) {
    if (wsClients.size === 0) return;

    const message = JSON.stringify({ type, payload });
    wsClients.forEach((ws) => {
        if (ws.readyState === ws.OPEN) {
            ws.send(message);
        }
    });
}

async function syncConfigFromPython() {
    try {
        console.log(`Fetching config from Python (${PYTHON_API_URL})...`);
        const response = await axios.get(`${PYTHON_API_URL}/flowmeter_config`, { timeout: 5000 });
        if (response.data && response.data.flowmeter_config) {
            systemState.flowmeter_config = response.data.flowmeter_config;
            console.log(`Config synced: ${Object.keys(systemState.flowmeter_config).length} meters.`);
        }
    } catch (e) {
        console.error('Failed to sync config from Python server', e.message);
        setTimeout(syncConfigFromPython, 15000);
    }
}

async function pollDataFromPython() {
    try {
        const response = await axios.get(`${PYTHON_API_URL}/flowmeter_data`, { timeout: 5000 });
        if (response.data && response.data.flowmeter_states) {
            systemState.flow_data = response.data.flowmeter_states;
            systemState.last_updated = new Date().toISOString();

            const deviceStatuses = await getFlowMeterStatuses();

            broadcastToClients('flowmeter_states', {
                current_time: systemState.last_updated,
                flowmeter_states: systemState.flow_data,
                device_statuses: deviceStatuses,
            });
        }
    } catch (e) {
        console.error('Failed to poll data from Python server', e.message);
    }
}

if (Number.isFinite(POLL_INTERVAL_MS) && POLL_INTERVAL_MS > 0) {
    setInterval(pollDataFromPython, POLL_INTERVAL_MS);
}

if (router.ws) {
    router.ws('/ws', async (ws) => {
        wsClients.add(ws);
        console.log(`Client connected. Total: ${wsClients.size}`);

        try {
            const deviceStatuses = await getFlowMeterStatuses();
            ws.send(
                JSON.stringify({
                    type: 'flowmeter_update',
                    payload: {
                        current_time: systemState.last_updated,
                        flowmeter_states: systemState.flow_data,
                        device_statuses: deviceStatuses,
                    },
                }),
            );
        } catch {
            ws.send(
                JSON.stringify({
                    type: 'flowmeter_update',
                    payload: {
                        current_time: systemState.last_updated,
                        flowmeter_states: systemState.flow_data,
                    },
                }),
            );
        }
        ws.on('close', () => wsClients.delete(ws));
    });
}

router.get('/flowmeter_config', authenticate, (req, res) => {
    res.json({ flowmeter_config: systemState.flowmeter_config });
});

router.get('/flowmeter_data', authenticate, async (req, res) => {
    try {
        const deviceStatuses = await getFlowMeterStatuses();
        res.json({
            current_time: systemState.last_updated,
            flowmeter_states: systemState.flow_data,
            device_statuses: deviceStatuses,
        });
    } catch (err) {
        console.error('Error fetching flowmeter data:', err);
        res.json({
            current_time: systemState.last_updated,
            flowmeter_states: systemState.flow_data,
        });
    }
});

syncConfigFromPython();

export default router;
