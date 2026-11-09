import { bridgeCollectorWebSocket } from '../../utils/realtime-collector.js';

const TENTER_WEBSOCKET_PATH = '/ws/tenter_data';

export function bridgeTenterWebSocket(client, req) {
    bridgeCollectorWebSocket(client, req, {
        pathname: TENTER_WEBSOCKET_PATH,
        messageType: 'tenter_update',
        transformPayload: (payload) => payload,
        label: 'Tenter'
    });
}
