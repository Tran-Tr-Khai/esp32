import session from 'express-session';

import { query as defaultQuery } from '../utils/postgres.js';

const DEFAULT_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function defer(callback, ...args) {
    if (typeof callback === 'function') {
        queueMicrotask(() => callback(...args));
    }
}

function getExpiry(sessionData, ttlMs) {
    const cookieExpiry = sessionData?.cookie?.expires;
    const expiry = cookieExpiry ? new Date(cookieExpiry) : new Date(Date.now() + ttlMs);
    return Number.isNaN(expiry.getTime()) ? new Date(Date.now() + ttlMs) : expiry;
}

function parseSession(value) {
    return typeof value === 'string' ? JSON.parse(value) : value;
}

export class PostgresSessionStore extends session.Store {
    constructor({ queryFn = defaultQuery, ttlMs = DEFAULT_TTL_MS } = {}) {
        super();
        this.query = queryFn;
        this.ttlMs = ttlMs;
    }

    get(sid, callback) {
        this.query(
            `SELECT sess
             FROM auth.sessions
             WHERE sid = $1 AND expire > CURRENT_TIMESTAMP`,
            [sid]
        )
            .then(({ rows }) => defer(callback, null, rows[0] ? parseSession(rows[0].sess) : null))
            .catch((error) => defer(callback, error));
    }

    set(sid, sessionData, callback) {
        this.query(
            `INSERT INTO auth.sessions (sid, sess, expire)
             VALUES ($1, $2::json, $3)
             ON CONFLICT (sid) DO UPDATE
             SET sess = EXCLUDED.sess,
                 expire = EXCLUDED.expire`,
            [sid, JSON.stringify(sessionData), getExpiry(sessionData, this.ttlMs)]
        )
            .then(() => defer(callback, null))
            .catch((error) => defer(callback, error));
    }

    touch(sid, sessionData, callback) {
        this.query(
            `UPDATE auth.sessions
             SET expire = $2
             WHERE sid = $1`,
            [sid, getExpiry(sessionData, this.ttlMs)]
        )
            .then(() => defer(callback, null))
            .catch((error) => defer(callback, error));
    }

    destroy(sid, callback) {
        this.query('DELETE FROM auth.sessions WHERE sid = $1', [sid])
            .then(() => defer(callback, null))
            .catch((error) => defer(callback, error));
    }

    clear(callback) {
        this.query('DELETE FROM auth.sessions')
            .then(() => defer(callback, null))
            .catch((error) => defer(callback, error));
    }

    length(callback) {
        this.query(
            'SELECT COUNT(*)::integer AS count FROM auth.sessions WHERE expire > CURRENT_TIMESTAMP'
        )
            .then(({ rows }) => defer(callback, null, rows[0]?.count || 0))
            .catch((error) => defer(callback, error));
    }

    all(callback) {
        this.query(
            `SELECT sess
             FROM auth.sessions
             WHERE expire > CURRENT_TIMESTAMP`
        )
            .then(({ rows }) =>
                defer(
                    callback,
                    null,
                    rows.map(({ sess }) => parseSession(sess))
                )
            )
            .catch((error) => defer(callback, error));
    }
}
