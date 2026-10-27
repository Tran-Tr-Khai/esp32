import { bridgeCollectorWebSocket } from '../../utils/realtime-collector.js';

const MACHINE_WEBSOCKET_PATH = '/ws/machine_data';

export function bridgeMachineWebSocket(client, req) {
    bridgeCollectorWebSocket(client, req, {
        pathname: MACHINE_WEBSOCKET_PATH,
        messageType: 'machine_update',
        transformPayload: (payload) => payload,
        label: 'Machine'
    });
}
