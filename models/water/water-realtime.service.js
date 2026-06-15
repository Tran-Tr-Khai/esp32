function requireProvider(provider, name) {
    if (typeof provider !== 'function') {
        throw new Error(`${name} provider is required`);
    }
    return provider;
}

function createMessage(type, payload) {
    return JSON.stringify({ type, payload });
}

export function createWaterRealtimeService({
    configProvider,
    dataProvider,
    statusProvider,
    intervalMs = 2000,
    configRetryMs = 15000,
    setIntervalProvider = setInterval,
    clearIntervalProvider = clearInterval,
    setTimeoutProvider = setTimeout,
    clearTimeoutProvider = clearTimeout,
    nowProvider = () => new Date().toISOString(),
    logger = console,
} = {}) {
    const loadConfig = requireProvider(configProvider, 'config');
    const loadData = requireProvider(dataProvider, 'data');
    const loadStatuses = requireProvider(statusProvider, 'status');
    const clients = new Set();
    const state = {
        flowmeterConfig: {},
        flowmeterData: {},
        lastUpdated: null,
    };

    let intervalHandle = null;
    let configRetryHandle = null;
    let isStarted = false;
    let statusErrorLogged = false;

    function getSnapshot() {
        return {
            current_time: state.lastUpdated,
            flowmeter_states: state.flowmeterData,
        };
    }

    function getConfigSnapshot() {
        return { flowmeter_config: state.flowmeterConfig };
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
                logger.error('Failed to load Water device statuses', error.message);
                statusErrorLogged = true;
            }
        }
        return payload;
    }

    async function syncConfig() {
        try {
            const config = await loadConfig();
            if (config) {
                state.flowmeterConfig = config;
                logger.log(`Config synced: ${Object.keys(config).length} meters.`);
            }
        } catch (error) {
            logger.error('Failed to sync config from Python server', error.message);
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
            const flowmeterData = await loadData();
            if (!flowmeterData) return;

            state.flowmeterData = flowmeterData;
            state.lastUpdated = nowProvider();

            broadcast('flowmeter_states', await getSnapshotWithStatuses());
        } catch (error) {
            logger.error('Failed to poll data from Python server', error.message);
        }
    }

    async function sendSnapshot(client) {
        try {
            const deviceStatuses = await loadStatuses();
            client.send(
                createMessage('flowmeter_update', {
                    ...getSnapshot(),
                    device_statuses: deviceStatuses,
                }),
            );
        } catch {
            client.send(createMessage('flowmeter_update', getSnapshot()));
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
        syncConfig,
    };
}
