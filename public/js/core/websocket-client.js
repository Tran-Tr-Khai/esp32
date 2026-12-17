const DEFAULT_RECONNECT_DELAY_MS = 3_000;

function createWebSocketUrl(path, locationRef = globalThis.location) {
    if (!path) {
        throw new TypeError('A WebSocket path or URL is required');
    }

    const baseUrl = locationRef?.href || `${locationRef?.protocol}//${locationRef?.host}/`;
    const url = new URL(path, baseUrl);

    if (url.protocol === 'http:' || url.protocol === 'https:') {
        url.protocol = locationRef?.protocol === 'https:' ? 'wss:' : 'ws:';
    }

    return url.toString();
}

function addSocketListener(socket, eventName, handler) {
    if (typeof socket.addEventListener === 'function') {
        socket.addEventListener(eventName, handler);
        return;
    }

    socket[`on${eventName}`] = handler;
}

export function createWebSocketClient({
    path,
    url,
    reconnectDelayMs = DEFAULT_RECONNECT_DELAY_MS,
    WebSocketConstructor = globalThis.WebSocket,
    locationRef = globalThis.location,
    windowRef = globalThis,
    documentRef = globalThis.document,
    pauseWhenHidden = false,
    stopOnPageHide = false,
    parseMessage = (data) => JSON.parse(data),
    onOpen = () => {},
    onMessage = () => {},
    onError = () => {},
    onMessageError = onError,
    onClose = () => {}
} = {}) {
    if (typeof WebSocketConstructor !== 'function') {
        throw new TypeError('A WebSocket implementation is required');
    }

    const socketUrl = url || createWebSocketUrl(path, locationRef);
    let socket = null;
    let reconnectTimer = null;
    let started = false;
    let paused = false;
    let lifecycleBound = false;
    const openState = WebSocketConstructor.OPEN ?? 1;
    const connectingState = WebSocketConstructor.CONNECTING ?? 0;

    function isVisible() {
        return !pauseWhenHidden || !documentRef?.hidden;
    }

    function clearReconnectTimer() {
        if (reconnectTimer === null) return;
        windowRef.clearTimeout(reconnectTimer);
        reconnectTimer = null;
    }

    function scheduleReconnect() {
        if (!started || paused || reconnectTimer !== null || !isVisible()) return;

        const configuredDelay = typeof reconnectDelayMs === 'function'
            ? reconnectDelayMs()
            : reconnectDelayMs;
        const delay = Number.isFinite(configuredDelay) && configuredDelay >= 0
            ? configuredDelay
            : DEFAULT_RECONNECT_DELAY_MS;

        reconnectTimer = windowRef.setTimeout(() => {
            reconnectTimer = null;
            connect();
        }, delay);
    }

    function closeSocket() {
        if (!socket) return;

        const currentSocket = socket;
        socket = null;
        if (typeof currentSocket.close === 'function') {
            currentSocket.close();
        }
    }

    function handleMessage(currentSocket, event) {
        if (!started || paused || socket !== currentSocket) return;

        let message;
        try {
            message = parseMessage(event.data);
        } catch (error) {
            onMessageError(error);
            return;
        }

        try {
            Promise.resolve(onMessage(message)).catch(onError);
        } catch (error) {
            onMessageError(error);
        }
    }

    function connect() {
        if (
            !started ||
            paused ||
            !isVisible() ||
            socket?.readyState === openState ||
            socket?.readyState === connectingState
        ) {
            return;
        }

        let currentSocket;
        try {
            currentSocket = new WebSocketConstructor(socketUrl);
        } catch (error) {
            onError(error);
            scheduleReconnect();
            return;
        }

        socket = currentSocket;
        addSocketListener(currentSocket, 'open', () => {
            if (socket === currentSocket) onOpen();
        });
        addSocketListener(currentSocket, 'message', (event) => handleMessage(currentSocket, event));
        addSocketListener(currentSocket, 'error', (event) => {
            onError(event);
            currentSocket.close();
        });
        addSocketListener(currentSocket, 'close', () => {
            if (socket !== currentSocket) return;

            socket = null;
            onClose();
            scheduleReconnect();
        });
    }

    function pause() {
        paused = true;
        clearReconnectTimer();
        closeSocket();
    }

    function handleVisibilityChange() {
        if (!started) return;

        if (documentRef.hidden) {
            pause();
            return;
        }

        paused = false;
        connect();
    }

    function handlePageHide() {
        stop();
    }

    function bindLifecycle() {
        if (lifecycleBound || !pauseWhenHidden || !documentRef?.addEventListener) return;

        documentRef.addEventListener('visibilitychange', handleVisibilityChange);
        if (stopOnPageHide && windowRef?.addEventListener) {
            windowRef.addEventListener('pagehide', handlePageHide, { once: true });
        }
        lifecycleBound = true;
    }

    function unbindLifecycle() {
        if (!lifecycleBound) return;

        documentRef?.removeEventListener?.('visibilitychange', handleVisibilityChange);
        if (stopOnPageHide) {
            windowRef?.removeEventListener?.('pagehide', handlePageHide);
        }
        lifecycleBound = false;
    }

    function start() {
        if (started) return;

        started = true;
        paused = false;
        bindLifecycle();
        connect();
    }

    function stop() {
        started = false;
        paused = false;
        clearReconnectTimer();
        closeSocket();
        unbindLifecycle();
    }

    function reconnect() {
        if (!started) return;
        closeSocket();
        connect();
    }

    return { reconnect, start, stop };
}
