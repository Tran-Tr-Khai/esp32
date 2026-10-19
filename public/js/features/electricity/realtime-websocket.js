const DEFAULT_RECONNECT_DELAY_MS = 3_000;

export function createWebSocketUrl(path, locationRef = globalThis.location) {
    const scheme = locationRef?.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${scheme}//${locationRef.host}${path}`;
}

export function unwrapPowerMeterPayload(message) {
    return message?.type === 'powermeter_update' ? message.payload : message;
}

export function createReconnectingWebSocket({
    path,
    url,
    reconnectDelayMs = DEFAULT_RECONNECT_DELAY_MS,
    WebSocketConstructor = globalThis.WebSocket,
    locationRef = globalThis.location,
    windowRef = globalThis,
    onOpen,
    onMessage,
    onError,
    onClose
} = {}) {
    if (typeof WebSocketConstructor !== 'function') {
        throw new TypeError('A WebSocket implementation is required');
    }

    const socketUrl = url || createWebSocketUrl(path, locationRef);
    let socket = null;
    let reconnectTimer = null;
    let stopped = false;

    function scheduleReconnect() {
        if (stopped || reconnectTimer !== null) return;

        reconnectTimer = windowRef.setTimeout(() => {
            reconnectTimer = null;
            connect();
        }, reconnectDelayMs);
    }

    function connect() {
        if (stopped) return;

        let currentSocket;
        try {
            currentSocket = new WebSocketConstructor(socketUrl);
        } catch (error) {
            onError?.(error);
            scheduleReconnect();
            return;
        }

        socket = currentSocket;
        currentSocket.addEventListener('open', () => onOpen?.());
        currentSocket.addEventListener('message', (event) => {
            try {
                onMessage?.(unwrapPowerMeterPayload(JSON.parse(event.data)));
            } catch (error) {
                onError?.(error);
            }
        });
        currentSocket.addEventListener('error', (event) => {
            onError?.(event);
            currentSocket.close();
        });
        currentSocket.addEventListener('close', () => {
            if (socket !== currentSocket) return;

            socket = null;
            onClose?.();
            scheduleReconnect();
        });
    }

    function stop() {
        stopped = true;
        if (reconnectTimer !== null) {
            windowRef.clearTimeout(reconnectTimer);
            reconnectTimer = null;
        }

        socket?.close();
        socket = null;
    }

    connect();

    return {
        stop,
        reconnect: () => {
            if (!stopped) socket?.close();
        },
        getSocket: () => socket
    };
}
