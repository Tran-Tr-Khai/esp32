export function createPoller(
    task,
    {
        intervalMs,
        runImmediately = true,
        onError = console.error,
        setIntervalImpl = globalThis.setInterval,
        clearIntervalImpl = globalThis.clearInterval
    } = {}
) {
    if (typeof task !== 'function') {
        throw new TypeError('Poller task must be a function');
    }
    if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
        throw new TypeError('Poller intervalMs must be a positive number');
    }

    let intervalId = null;
    let isRunning = false;

    async function run() {
        if (isRunning) {
            return;
        }

        isRunning = true;
        try {
            await task();
        } catch (error) {
            onError?.(error);
        } finally {
            isRunning = false;
        }
    }

    function start() {
        if (intervalId !== null) {
            return;
        }

        if (runImmediately) {
            void run();
        }
        intervalId = setIntervalImpl(run, intervalMs);
    }

    function stop() {
        if (intervalId === null) {
            return;
        }

        clearIntervalImpl(intervalId);
        intervalId = null;
    }

    function bindToPageLifecycle(target = globalThis.window) {
        if (!target?.addEventListener) {
            return () => {};
        }

        target.addEventListener('pagehide', stop);
        target.addEventListener('beforeunload', stop);

        return () => {
            target.removeEventListener('pagehide', stop);
            target.removeEventListener('beforeunload', stop);
        };
    }

    return {
        bindToPageLifecycle,
        isActive: () => intervalId !== null,
        run,
        start,
        stop
    };
}
