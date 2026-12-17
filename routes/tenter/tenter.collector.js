import { bridgeCollectorWebSocket } from '../../utils/realtime-collector.js';

const TENTER_WEBSOCKET_PATH = '/ws/tenter_data';

export function bridgeTenterWebSocket(client, req) {
    bridgeCollectorWebSocket(client, req, {
        pathname: TENTER_WEBSOCKET_PATH,
        messageType: 'tenter_update',
        transformPayload: (payload) => payload,
        label: 'Tenter',
        onUpstreamError: ({ error, client: downstream }) => {
            const forbidden = /Unexpected server response:\s*403/.test(error.message);
            if (!forbidden) {
                console.error('[Tenter] Realtime collector connection failed', error.message);
            }

            if (downstream.readyState !== 1) return;

            downstream.send(JSON.stringify({
                type: 'tenter_update',
                payload: {
                    current_time: new Date().toISOString(),
                    tenter_states: {}
                }
            }));
            downstream.close(forbidden ? 1000 : 1011, 'Collector unavailable');
        }
    });
}
