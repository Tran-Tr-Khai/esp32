import axios from 'axios';

import {
    bridgeCollectorWebSocket,
    getCollectorHttpUrl
} from '../../utils/realtime-collector.js';

const POWER_DATA_PATH = '/powermeter_data';
const POWER_WEBSOCKET_PATH = '/ws/powermeter_data';

function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function buildDeviceStatuses(states) {
    return Object.fromEntries(
        Object.entries(states).map(([deviceId, state]) => [
            deviceId,
            {
                is_online: state?.status === 'connected',
                last_seen: state?.update_time || null
            }
        ])
    );
}

export function normalizePowerSnapshot(payload) {
    if (!isRecord(payload) || !isRecord(payload.powermeter_states)) {
        throw new Error('Power collector returned an invalid snapshot');
    }

    return {
        ...payload,
        device_statuses: isRecord(payload.device_statuses)
            ? payload.device_statuses
            : buildDeviceStatuses(payload.powermeter_states)
    };
}

export async function getPowerMeterSnapshot() {
    const response = await axios.get(getCollectorHttpUrl(POWER_DATA_PATH), {
        timeout: 5_000
    });
    return normalizePowerSnapshot(response.data);
}

export function bridgePowerMeterWebSocket(client, req) {
    bridgeCollectorWebSocket(client, req, {
        pathname: POWER_WEBSOCKET_PATH,
        messageType: 'powermeter_update',
        transformPayload: normalizePowerSnapshot,
        label: 'Electricity'
    });
}
