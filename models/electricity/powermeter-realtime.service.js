function requireProvider(provider, name) {
    if (typeof provider !== 'function') {
        throw new Error(`${name} provider is required`);
    }
    return provider;
}

function createMessage(type, payload) {
    return JSON.stringify({ type, payload });
}

export function createPowerMeterRealtimeService({
    configProvider,
    dataProvider,
    statusProvider,
    intervalMs = 2000,
    configRetryMs = 5000,
    setIntervalProvider = setInterval,
    clearIntervalProvider = clearInterval,
    setTimeoutProvider = setTimeout,
    clearTimeoutProvider = clearTimeout,
    nowProvider = () => new Date().toISOString(),
    logger = console,
    maxClientBufferBytes = 1024 * 1024
} = {}) {
    const loadConfig = requireProvider(configProvider, 'config');
    const loadData = requireProvider(dataProvider, 'data');
    const loadStatuses = requireProvider(statusProvider, 'status');
    const clients = new Map();
    const state = {
        powermeterConfig: {},
        powermeterData: {},
        lastUpdated: null
    };

    let intervalHandle = null;
    let configRetryHandle = null;
    let isStarted = false;
    let statusErrorLogged = false;
    let pollPromise = null;

    function removeClient(client) {
        const handlers = clients.get(client);
        if (!handlers) return clients.size;

        clients.delete(client);
        client.off?.('close', handlers.onClose);
        client.off?.('error', handlers.onError);
        return clients.size;
    }

    function send(client, message) {
        if (!clients.has(client) || client.readyState !== 1) {
            removeClient(client);
            return false;
        }

        const messageBytes = Buffer.byteLength(message);
        if ((Number(client.bufferedAmount) || 0) + messageBytes > maxClientBufferBytes) {
            client.terminate?.();
            removeClient(client);
            return false;
        }

        try {
            client.send(message);
            return true;
        } catch {
            client.terminate?.();
            removeClient(client);
            return false;
        }
    }

    function getSnapshot() {
        return {
            current_time: state.lastUpdated,
            powermeter_states: state.powermeterData
        };
    }

    function getConfigSnapshot() {
        return { powermeter_config: state.powermeterConfig };
    }

    function broadcast(type, payload) {
        if (clients.size === 0) return;

        const message = createMessage(type, payload);
        clients.forEach((_handlers, client) => send(client, message));
    }

    async function getSnapshotWithStatuses() {
        const payload = getSnapshot();
        try {
            payload.device_statuses = await loadStatuses();
            statusErrorLogged = false;
        } catch (error) {
            if (!statusErrorLogged) {
                logger.error('Failed to load Power Meter device statuses', error.message);
                statusErrorLogged = true;
            }
        }
        return payload;
    }

    async function syncConfig() {
        try {
            const config = await loadConfig();
            if (config) {
                state.powermeterConfig = config;
                logger.log(`[Startup] Config synced: ${Object.keys(config).length} meters.`);
            }
        } catch (error) {
            logger.error(
                '[Startup] Failed to sync config from Python. Is Python running?',
                error.message
            );
            if (isStarted && !configRetryHandle) {
                configRetryHandle = setTimeoutProvider(() => {
                    configRetryHandle = null;
                    void syncConfig();
                }, configRetryMs);
            }
        }
    }

    async function runPoll() {
        const powermeterData = await loadData();
        if (!powermeterData) return false;

        state.powermeterData = powermeterData;
        state.lastUpdated = nowProvider();

        if (clients.size > 0) {
            broadcast('powermeter_update', await getSnapshotWithStatuses());
        }
        return true;
    }

    async function poll() {
        if (pollPromise) return pollPromise;

        pollPromise = runPoll().catch(() => false);
        try {
            return await pollPromise;
        } finally {
            pollPromise = null;
        }
    }

    async function sendSnapshot(client) {
        try {
            const deviceStatuses = await loadStatuses();
            return send(
                client,
                createMessage('powermeter_update', {
                    ...getSnapshot(),
                    device_statuses: deviceStatuses
                })
            );
        } catch (_) {
            return send(client, createMessage('powermeter_update', getSnapshot()));
        }
    }

    function addClient(client) {
        if (clients.has(client)) return clients.size;

        const handlers = {
            onClose: () => removeClient(client),
            onError: () => removeClient(client)
        };
        clients.set(client, handlers);
        client.once?.('close', handlers.onClose);
        client.once?.('error', handlers.onError);
        return clients.size;
    }

    function start() {
        if (isStarted) return false;

        isStarted = true;
        void syncConfig();
        intervalHandle = setIntervalProvider(() => void poll(), intervalMs);
        return true;
    }

    function stop() {
        if (intervalHandle !== null) {
            clearIntervalProvider(intervalHandle);
            intervalHandle = null;
        }
        if (configRetryHandle !== null) {
            clearTimeoutProvider(configRetryHandle);
            configRetryHandle = null;
        }
        for (const client of [...clients.keys()]) {
            client.terminate?.();
            removeClient(client);
        }
        isStarted = false;
    }

    return {
        addClient,
        getClientCount: () => clients.size,
        getConfigSnapshot,
        getDeviceStatuses: loadStatuses,
        getSnapshot,
        isStarted: () => isStarted,
        poll,
        removeClient,
        sendSnapshot,
        start,
        stop,
        syncConfig
    };
}
