import WebSocket from 'ws';

const DEFAULT_COLLECTOR_URL = 'http://localhost:5001';

function collectorBaseUrl() {
    const value = process.env.COLLECTOR_URL || DEFAULT_COLLECTOR_URL;

    try {
        return new URL(value);
    } catch (error) {
        throw new Error('COLLECTOR_URL is invalid', { cause: error });
    }
}

function collectorUrl(pathname, protocol) {
    const url = collectorBaseUrl();
    url.protocol = protocol;
    url.pathname = pathname;
    url.search = '';
    url.hash = '';
    return url.toString();
}

export function getCollectorHttpUrl(pathname) {
    const baseProtocol = collectorBaseUrl().protocol;
    return collectorUrl(pathname, baseProtocol === 'https:' ? 'https:' : 'http:');
}

export function getCollectorWebSocketUrl(pathname) {
    const baseProtocol = collectorBaseUrl().protocol;
    return collectorUrl(pathname, baseProtocol === 'https:' ? 'wss:' : 'ws:');
}

export function bridgeCollectorWebSocket(
    client,
    req,
    { pathname, messageType, transformPayload, label, onUpstreamError }
) {
    if (!req.session?.user) {
        client.close(1008, 'Authentication required');
        return;
    }

    const upstream = new WebSocket(getCollectorWebSocketUrl(pathname));
    const closeUpstream = () => {
        if (
            upstream.readyState === WebSocket.OPEN ||
            upstream.readyState === WebSocket.CONNECTING
        ) {
            upstream.close();
        }
    };

    upstream.on('message', async (data, isBinary) => {
        if (isBinary || client.readyState !== WebSocket.OPEN) return;

        try {
            const sourcePayload = JSON.parse(data.toString());
            const payload = await transformPayload(sourcePayload);
            client.send(JSON.stringify({ type: messageType, payload }));
        } catch (error) {
            console.error(`[${label}] Invalid realtime collector payload`, error.message);
            closeUpstream();
            client.close(1011, 'Invalid collector payload');
        }
    });

    upstream.on('error', (error) => {
        if (typeof onUpstreamError === 'function') {
            onUpstreamError({ error, client, label });
            return;
        }
        console.error(`[${label}] Realtime collector connection failed`, error.message);
        if (client.readyState === WebSocket.OPEN) {
            client.close(1011, 'Collector unavailable');
        }
    });

    upstream.on('close', () => {
        if (client.readyState === WebSocket.OPEN) {
            client.close(1011, 'Collector disconnected');
        }
    });

    client.on('close', closeUpstream);
    client.on('error', closeUpstream);
}
