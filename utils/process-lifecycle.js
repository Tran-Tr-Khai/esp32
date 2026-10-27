import { performance } from 'node:perf_hooks';

export function createStartupLogger(enabled) {
    const startedAt = performance.now();
    return (step) => {
        if (enabled) console.log(`[BOOT +${Math.round(performance.now() - startedAt)}ms] ${step}`);
    };
}

export function requestTimingMiddleware(enabled) {
    if (!enabled) return null;
    return (req, res, next) => {
        const startedAt = performance.now();
        res.once('finish', () => {
            console.log(`[HTTP ${req.method} ${req.originalUrl}] ${res.statusCode} ${Math.round(
                performance.now() - startedAt
            )}ms`);
        });
        next();
    };
}

export function startResourceMonitor(relay, intervalMs = Number.parseInt(
    process.env.RESOURCE_MONITOR_INTERVAL_MS || '0',
    10
)) {
    if (!(intervalMs > 0)) return null;

    const monitor = setInterval(() => {
        const memory = process.memoryUsage();
        const stats = relay.getStats();
        const toMb = (bytes) => Math.round(bytes / 1024 / 1024);

        console.log('[RESOURCE]', {
            pid: process.pid,
            rssMB: toMb(memory.rss),
            heapUsedMB: toMb(memory.heapUsed),
            externalMB: toMb(memory.external),
            arrayBuffersMB: toMb(memory.arrayBuffers || 0),
            rtspStreams: stats.streams,
            rtspClients: stats.clients,
            rtspBufferedMB: toMb(stats.bufferedBytes)
        });
    }, intervalMs);
    monitor.unref?.();
    return monitor;
}

export function registerShutdown({ server, webSockets, relay, monitor, closeDatabase }) {
    let isShuttingDown = false;

    const shutdown = async () => {
        if (isShuttingDown) return;
        isShuttingDown = true;
        console.log('Shutting down server...');

        const forceExitTimeout = setTimeout(() => {
            console.error('Forced shutdown after 10 seconds.');
            process.exit(1);
        }, 10_000);

        try {
            const serverClosed = new Promise((resolve, reject) => {
                server.close((error) => error ? reject(error) : resolve());
            });

            if (monitor) clearInterval(monitor);
            relay.closeAll();
            for (const client of webSockets.clients) client.close(1001, 'Server shutting down');

            await serverClosed;
            await closeDatabase();
            clearTimeout(forceExitTimeout);
            process.exit(0);
        } catch (error) {
            console.error('Shutdown failed:', error.message);
            process.exit(1);
        }
    };

    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
}
