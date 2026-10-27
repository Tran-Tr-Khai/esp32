import { spawn } from 'child_process';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const bundledFfmpegPath = require('ffmpeg-static');

const OPEN = 1;
const MB = 1024 * 1024;
const DEFAULT_MAX_CLIENT_BUFFER_BYTES = 4 * MB;
const DEFAULT_MAX_STREAMS = 16;
const DEFAULT_MAX_CLIENTS_PER_STREAM = 10;
const DEFAULT_MAX_TOTAL_CLIENTS = 100;
const DEFAULT_HEARTBEAT_MS = 15_000;
const DEFAULT_STOP_GRACE_MS = 3_000;

function toPositiveInteger(value, fallback) {
    const parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function redactRtspUrl(url) {
    try {
        const parsed = new URL(url);
        if (parsed.username) parsed.username = '***';
        if (parsed.password) parsed.password = '***';
        return parsed.toString();
    } catch {
        return '<invalid-rtsp-url>';
    }
}

function terminateSocket(socket) {
    try {
        socket.terminate?.();
    } catch {
        // The transport may already have destroyed the socket.
    }
}

class RtspStream {
    constructor(options) {
        Object.assign(this, options);
        this.clients = new Map();
        this.child = null;
        this.heartbeatHandle = null;
        this.forceKillHandle = null;
        this.stopped = false;
        this.lastBackpressureLogAt = 0;
    }

    addClient(socket) {
        if (this.stopped || this.clients.size >= this.maxClients) {
            try {
                socket.close?.(1013, 'Camera stream is busy');
            } finally {
                terminateSocket(socket);
            }
            return false;
        }

        const header = Buffer.alloc(8);
        header.write('jsmp');
        header.writeUInt16BE(0, 4);
        header.writeUInt16BE(0, 6);

        if (!this.send(socket, header)) return false;

        const state = {
            alive: true,
            onClose: () => this.removeClient(socket),
            onError: () => this.removeClient(socket),
            onPong: () => {
                state.alive = true;
            }
        };

        this.clients.set(socket, state);
        socket.once?.('close', state.onClose);
        socket.once?.('error', state.onError);
        socket.on?.('pong', state.onPong);

        this.startHeartbeat();
        this.startFfmpeg();
        return true;
    }

    removeClient(socket) {
        const state = this.clients.get(socket);
        if (!state) return false;

        this.clients.delete(socket);
        socket.off?.('close', state.onClose);
        socket.off?.('error', state.onError);
        socket.off?.('pong', state.onPong);

        if (this.clients.size === 0) this.stop();
        return true;
    }

    send(socket, chunk) {
        if (socket.readyState !== OPEN) {
            terminateSocket(socket);
            this.removeClient(socket);
            return false;
        }

        const pendingBytes = Number(socket.bufferedAmount) || 0;
        if (pendingBytes + chunk.length > this.maxClientBufferBytes) {
            const now = Date.now();
            if (now - this.lastBackpressureLogAt >= 10_000) {
                this.lastBackpressureLogAt = now;
                this.logger.warn(
                    `[RTSP] Terminating slow client with ${Math.round(pendingBytes / MB)} MB buffered`
                );
            }
            terminateSocket(socket);
            this.removeClient(socket);
            return false;
        }

        try {
            socket.send(chunk, { binary: true });
            return true;
        } catch {
            terminateSocket(socket);
            this.removeClient(socket);
            return false;
        }
    }

    broadcast(chunk) {
        for (const socket of [...this.clients.keys()]) {
            this.send(socket, chunk);
        }
    }

    startFfmpeg() {
        if (this.child || this.stopped || this.clients.size === 0) return;

        const args = [
            ...(this.transport ? ['-rtsp_transport', this.transport] : []),
            '-i',
            this.url,
            '-f',
            'mpegts',
            '-codec:v',
            'mpeg1video',
            '-r',
            '30',
            '-an',
            ...this.additionalFlags,
            '-'
        ];

        const child = this.spawnProcess(this.ffmpegPath, args, {
            detached: false,
            windowsHide: this.windowsHide,
            stdio: ['ignore', 'pipe', 'pipe']
        });

        this.child = child;
        child.stdout.on('data', (chunk) => this.broadcast(chunk));
        // Always drain stderr. FFmpeg can block if its stderr pipe fills.
        child.stderr.on('data', () => {});

        child.once('error', (error) => {
            this.logger.error(
                `[RTSP] FFmpeg failed for ${redactRtspUrl(this.url)}: ${error.message}`
            );
            this.stop();
        });

        child.once('exit', (code, signal) => {
            if (!this.stopped && this.clients.size > 0) {
                this.logger.warn(
                    `[RTSP] FFmpeg exited for ${redactRtspUrl(this.url)} (code=${code}, signal=${signal})`
                );
            }
            this.stop();
        });
    }

    startHeartbeat() {
        if (this.heartbeatHandle || this.stopped) return;

        this.heartbeatHandle = setInterval(() => {
            for (const [socket, state] of this.clients) {
                if (!state.alive || socket.readyState !== OPEN) {
                    terminateSocket(socket);
                    this.removeClient(socket);
                    continue;
                }

                state.alive = false;
                try {
                    socket.ping?.();
                } catch {
                    terminateSocket(socket);
                    this.removeClient(socket);
                }
            }
        }, this.heartbeatMs);
        this.heartbeatHandle.unref?.();
    }

    stop() {
        if (this.stopped) return;
        this.stopped = true;

        if (this.heartbeatHandle) {
            clearInterval(this.heartbeatHandle);
            this.heartbeatHandle = null;
        }

        for (const [socket, state] of this.clients) {
            socket.off?.('close', state.onClose);
            socket.off?.('error', state.onError);
            socket.off?.('pong', state.onPong);
            terminateSocket(socket);
        }
        this.clients.clear();

        const child = this.child;
        this.child = null;
        if (child && child.exitCode === null && !child.killed) {
            try {
                child.kill('SIGTERM');
                this.forceKillHandle = setTimeout(() => {
                    if (child.exitCode === null) {
                        try {
                            child.kill('SIGKILL');
                        } catch {
                            // Process already exited.
                        }
                    }
                }, this.stopGraceMs);
                this.forceKillHandle.unref?.();
            } catch {
                // Process already exited.
            }
        }

        this.onIdle(this);
    }
}

export function createRtspRelay({
    ffmpegPath = process.env.FFMPEG_PATH || bundledFfmpegPath,
    maxClientBufferBytes = toPositiveInteger(
        process.env.RTSP_MAX_CLIENT_BUFFER_MB,
        DEFAULT_MAX_CLIENT_BUFFER_BYTES / MB
    ) * MB,
    maxStreams = toPositiveInteger(process.env.RTSP_MAX_STREAMS, DEFAULT_MAX_STREAMS),
    maxClientsPerStream = toPositiveInteger(
        process.env.RTSP_MAX_CLIENTS_PER_STREAM,
        DEFAULT_MAX_CLIENTS_PER_STREAM
    ),
    maxTotalClients = toPositiveInteger(
        process.env.RTSP_MAX_TOTAL_CLIENTS,
        DEFAULT_MAX_TOTAL_CLIENTS
    ),
    heartbeatMs = toPositiveInteger(process.env.RTSP_HEARTBEAT_MS, DEFAULT_HEARTBEAT_MS),
    stopGraceMs = DEFAULT_STOP_GRACE_MS,
    logger = console,
    spawnProcess = spawn
} = {}) {
    const streams = new Map();

    function proxy({ url, transport = 'tcp', additionalFlags = [], windowsHide = true }) {
        if (!url) throw new Error('RTSP URL is required');
        if (additionalFlags.includes('-rtsp_transport')) {
            throw new Error('Use the transport option instead of -rtsp_transport');
        }

        return (socket) => {
            const totalClients = [...streams.values()].reduce(
                (total, stream) => total + stream.clients.size,
                0
            );
            if (totalClients >= maxTotalClients) {
                try {
                    socket.close?.(1013, 'Too many camera clients');
                } finally {
                    terminateSocket(socket);
                }
                return false;
            }

            let stream = streams.get(url);

            if (!stream) {
                if (streams.size >= maxStreams) {
                    try {
                        socket.close?.(1013, 'Too many active camera streams');
                    } finally {
                        terminateSocket(socket);
                    }
                    return false;
                }

                stream = new RtspStream({
                    url,
                    transport,
                    additionalFlags: [...additionalFlags],
                    ffmpegPath,
                    windowsHide,
                    maxClientBufferBytes,
                    maxClients: maxClientsPerStream,
                    heartbeatMs,
                    stopGraceMs,
                    logger,
                    spawnProcess,
                    onIdle: (idleStream) => {
                        if (streams.get(url) === idleStream) {
                            streams.delete(url);
                        }
                    }
                });
                streams.set(url, stream);
            }

            const added = stream.addClient(socket);
            if (!added && stream.clients.size === 0) {
                stream.stop();
            }
            return added;
        };
    }

    function closeAll() {
        for (const stream of [...streams.values()]) {
            stream.stop();
        }
        streams.clear();
    }

    function getStats() {
        const activeStreams = [...streams.values()];
        return {
            streams: activeStreams.length,
            clients: activeStreams.reduce((total, stream) => total + stream.clients.size, 0),
            bufferedBytes: activeStreams.reduce(
                (total, stream) =>
                    total +
                    [...stream.clients.keys()].reduce(
                        (streamTotal, socket) => streamTotal + (Number(socket.bufferedAmount) || 0),
                        0
                    ),
                0
            )
        };
    }

    return { closeAll, getStats, proxy };
}
