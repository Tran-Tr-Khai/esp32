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
    logger = console
} = {}) {
    const loadConfig = requireProvider(configProvider, 'config');
    const loadData = requireProvider(dataProvider, 'data');
    const loadStatuses = requireProvider(statusProvider, 'status');
    const clients = new Set();
    const state = {
        powermeterConfig: {},
        powermeterData: {},
        lastUpdated: null
    };

    let intervalHandle = null;
    let configRetryHandle = null;
    let isStarted = false;
    let statusErrorLogged = false;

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
        clients.forEach((client) => {
            if (client.readyState === client.OPEN) {
                client.send(message);
            }
        });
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

    async function poll() {
        try {
            const powermeterData = await loadData();
            if (!powermeterData) return;

            state.powermeterData = powermeterData;
            state.lastUpdated = nowProvider();

            broadcast('powermeter_update', await getSnapshotWithStatuses());
        } catch (_) {
            // The next interval retries transient collector or database failures.
        }
    }

    async function sendSnapshot(client) {
        try {
            const deviceStatuses = await loadStatuses();
            client.send(
                createMessage('powermeter_update', {
                    ...getSnapshot(),
                    device_statuses: deviceStatuses
                })
            );
        } catch (_) {
            client.send(createMessage('powermeter_update', getSnapshot()));
        }
    }

    function addClient(client) {
        clients.add(client);
        return clients.size;
    }

    function removeClient(client) {
        clients.delete(client);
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
