import session from 'express-session';

const DEFAULT_TTL_MS = 12 * 60 * 60 * 1000;
const DEFAULT_MAX_ENTRIES = 10_000;
const DEFAULT_PRUNE_INTERVAL_MS = 5 * 60 * 1000;

function positiveInteger(value, fallback) {
    const parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function defer(callback, ...args) {
    if (typeof callback === 'function') {
        queueMicrotask(() => callback(...args));
    }
}

export class BoundedSessionStore extends session.Store {
    constructor({
        ttlMs = DEFAULT_TTL_MS,
        maxEntries = DEFAULT_MAX_ENTRIES,
        pruneIntervalMs = DEFAULT_PRUNE_INTERVAL_MS,
        now = Date.now
    } = {}) {
        super();
        this.ttlMs = positiveInteger(ttlMs, DEFAULT_TTL_MS);
        this.maxEntries = positiveInteger(maxEntries, DEFAULT_MAX_ENTRIES);
        this.now = now;
        this.sessions = new Map();

        this.pruneHandle = setInterval(
            () => this.pruneExpired(),
            positiveInteger(pruneIntervalMs, DEFAULT_PRUNE_INTERVAL_MS)
        );
        this.pruneHandle.unref?.();
    }

    resolveExpiry(sessionData) {
        const cookieExpiry = sessionData?.cookie?.expires;
        if (cookieExpiry) {
            const timestamp = new Date(cookieExpiry).getTime();
            if (Number.isFinite(timestamp)) return timestamp;
        }
        return this.now() + this.ttlMs;
    }

    pruneExpired() {
        const currentTime = this.now();
        for (const [sessionId, record] of this.sessions) {
            if (record.expiresAt <= currentTime) {
                this.sessions.delete(sessionId);
            }
        }
    }

    enforceLimit() {
        this.pruneExpired();
        while (this.sessions.size >= this.maxEntries) {
            const oldestSessionId = this.sessions.keys().next().value;
            if (oldestSessionId === undefined) break;
            this.sessions.delete(oldestSessionId);
        }
    }

    get(sessionId, callback) {
        const record = this.sessions.get(sessionId);
        if (!record) {
            defer(callback, null, null);
            return;
        }

        if (record.expiresAt <= this.now()) {
            this.sessions.delete(sessionId);
            defer(callback, null, null);
            return;
        }

        try {
            const sessionData = JSON.parse(record.serialized);
            // Refresh insertion order so the capacity limit evicts idle sessions first.
            this.sessions.delete(sessionId);
            this.sessions.set(sessionId, record);
            defer(callback, null, sessionData);
        } catch (error) {
            this.sessions.delete(sessionId);
            defer(callback, error);
        }
    }

    set(sessionId, sessionData, callback) {
        try {
            if (!this.sessions.has(sessionId)) this.enforceLimit();
            const record = {
                serialized: JSON.stringify(sessionData),
                expiresAt: this.resolveExpiry(sessionData)
            };
            this.sessions.delete(sessionId);
            this.sessions.set(sessionId, record);
            defer(callback, null);
        } catch (error) {
            defer(callback, error);
        }
    }

    touch(sessionId, sessionData, callback) {
        const record = this.sessions.get(sessionId);
        if (!record) {
            defer(callback, null);
            return;
        }

        try {
            const current = JSON.parse(record.serialized);
            current.cookie = sessionData.cookie;
            this.set(sessionId, current, callback);
        } catch (error) {
            this.sessions.delete(sessionId);
            defer(callback, error);
        }
    }

    destroy(sessionId, callback) {
        this.sessions.delete(sessionId);
        defer(callback, null);
    }

    clear(callback) {
        this.sessions.clear();
        defer(callback, null);
    }

    length(callback) {
        this.pruneExpired();
        defer(callback, null, this.sessions.size);
    }

    all(callback) {
        this.pruneExpired();
        try {
            const sessions = [...this.sessions.values()].map((record) =>
                JSON.parse(record.serialized)
            );
            defer(callback, null, sessions);
        } catch (error) {
            defer(callback, error);
        }
    }

    close() {
        if (this.pruneHandle) {
            clearInterval(this.pruneHandle);
            this.pruneHandle = null;
        }
        this.sessions.clear();
    }
}
