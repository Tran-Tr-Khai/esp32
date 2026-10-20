import session from 'express-session';
import dotenv from 'dotenv';

import { PostgresSessionStore } from './postgres-session-store.js';

dotenv.config();

const isProduction =
    process.env.NODE_ENV === 'production' || process.env.ENVIRONMENT === 'production';
const sessionSecret = process.env.SESSION_SECRET || (!isProduction && 'dev-session-secret');
const DEFAULT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

if (!sessionSecret) {
    throw new Error('SESSION_SECRET is required outside development mode');
}

const parsedSessionTtlMs = Number.parseInt(
    process.env.SESSION_TTL_MS || String(DEFAULT_SESSION_TTL_MS),
    10
);
const SESSION_TTL_MS =
    Number.isFinite(parsedSessionTtlMs) && parsedSessionTtlMs > 0
        ? parsedSessionTtlMs
        : DEFAULT_SESSION_TTL_MS;
const sessionStore = new PostgresSessionStore({ ttlMs: SESSION_TTL_MS });

export const SESSION_COOKIE_NAME = 'pns.sid';
const SECONDARY_AUTH_TTL_MS = 60 * 60 * 1000;

export const sessionConfig = session({
    name: SESSION_COOKIE_NAME,
    secret: sessionSecret,
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    proxy: isProduction,
    cookie: {
        httpOnly: true,
        maxAge: SESSION_TTL_MS,
        sameSite: 'lax',
        secure: process.env.SESSION_COOKIE_SECURE === 'true'
    }
});

function isApiRequest(req) {
    const path = String(req.originalUrl || req.path || '').split('?')[0];
    return /(?:^|\/)api(?:\/|$)/.test(path);
}

function loginPath(req) {
    const next = encodeURIComponent(req.originalUrl || '/');
    return `/account/login?next=${next}`;
}

export const authenticate = (req, res, next) => {
    if (!req.session.user) {
        if (isApiRequest(req)) {
            return res.status(401).json({ success: false, message: 'Authentication required' });
        }
        return res.redirect(loginPath(req));
    }

    req.user = req.session.user;
    next();
};

export const authorize = (allowedRoles) => {
    return (req, res, next) => {
        const user = req.user;
        if (!user || !user.role || !allowedRoles.includes(user.role)) {
            return res
                .status(403)
                .send(
                    '<h1>403 Forbidden</h1><p>You do not have permission to access this page</p>'
                );
        }
        next();
    };
};

export function getSecondaryAuthRemainingMs(sessionData) {
    const secondaryAuth = sessionData?.secondaryAuth;
    const userId = sessionData?.user?.id;
    const timestamp = Number(secondaryAuth?.timestamp);

    if (
        !secondaryAuth?.verified ||
        userId == null ||
        secondaryAuth.userId == null ||
        String(secondaryAuth.userId) !== String(userId) ||
        !Number.isFinite(timestamp)
    ) {
        return 0;
    }

    return Math.max(0, SECONDARY_AUTH_TTL_MS - (Date.now() - timestamp));
}

export const requireSecondaryAuth = (req, res, next) => {
    if (!req.session.user) {
        return res.status(401).json({
            success: false,
            message: 'You must be logged in'
        });
    }

    if (!getSecondaryAuthRemainingMs(req.session)) {
        if (isApiRequest(req)) {
            return res.status(403).json({
                success: false,
                message: 'Secondary authentication required',
                requiresSecondaryAuth: true
            });
        }
        return res
            .status(403)
            .send(
                '<h1>403 Forbidden</h1><p>Secondary authentication required to access this feature</p>'
            );
    }

    next();
};

export const authenticateWebSocket = (ws, req, next) => {
    const user = req.session?.user;
    if (!user) {
        ws.close(4001, 'Authentication required');
        return;
    }

    req.user = user;
    next();
};
