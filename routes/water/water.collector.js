import axios from 'axios';

import {
    bridgeCollectorWebSocket,
    getCollectorHttpUrl
} from '../../utils/realtime-collector.js';

const FLOW_DATA_PATH = '/flowmeter_data';
const FLOW_WEBSOCKET_PATH = '/ws/flowmeter_data';
const ALARM_WEBSOCKET_PATH = '/ws/wateralarm_data';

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

export function normalizeFlowSnapshot(payload) {
    if (!isRecord(payload) || !isRecord(payload.flowmeter_states)) {
        throw new Error('Flow collector returned an invalid snapshot');
    }

    return {
        ...payload,
        device_statuses: isRecord(payload.device_statuses)
            ? payload.device_statuses
            : buildDeviceStatuses(payload.flowmeter_states)
    };
}

export async function getFlowMeterSnapshot() {
    const response = await axios.get(getCollectorHttpUrl(FLOW_DATA_PATH), {
        timeout: 5_000
    });
    return normalizeFlowSnapshot(response.data);
}

export function bridgeFlowMeterWebSocket(client, req) {
    bridgeCollectorWebSocket(client, req, {
        pathname: FLOW_WEBSOCKET_PATH,
        messageType: 'flowmeter_update',
        transformPayload: normalizeFlowSnapshot,
        label: 'Water'
    });
}

export function normalizeWaterAlarmSnapshot(payload) {
    if (!isRecord(payload) || !isRecord(payload.data)) {
        throw new Error('Water alarm collector returned an invalid snapshot');
    }

    return payload;
}

export function bridgeWaterAlarmWebSocket(client, req) {
    bridgeCollectorWebSocket(client, req, {
        pathname: ALARM_WEBSOCKET_PATH,
        messageType: 'water_alarm_update',
        transformPayload: normalizeWaterAlarmSnapshot,
        label: 'Water Alarm'
    });
}
