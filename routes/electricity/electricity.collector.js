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

    const derivedStatuses = buildDeviceStatuses(payload.powermeter_states);
    const suppliedStatuses = isRecord(payload.device_statuses) ? payload.device_statuses : {};

    return {
        ...payload,
        // Fill missing entries as well as a missing status map. The collector can
        // send an empty map while the live states already contain the real status.
        device_statuses: { ...derivedStatuses, ...suppliedStatuses }
    };
}

export async function getPowerMeterSnapshot() {
    const response = await axios.get(getCollectorHttpUrl(POWER_DATA_PATH), {
        timeout: 5_000
    });
    return normalizePowerSnapshot(response.data);
}

export function bridgePowerMeterWebSocket(client, req) {
    const role = req.session?.user?.role;
    if (!['ADMIN', 'SYSADMIN'].includes(role)) {
        client.close(1008, 'Permission denied');
        return;
    }

    bridgeCollectorWebSocket(client, req, {
        pathname: POWER_WEBSOCKET_PATH,
        messageType: 'powermeter_update',
        transformPayload: normalizePowerSnapshot,
        label: 'Electricity'
    });
}
