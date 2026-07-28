import jwt from 'jsonwebtoken';
import session from 'express-session';
import dotenv from 'dotenv';
import { BoundedSessionStore } from './bounded-session-store.js';

dotenv.config();
const secretKey = process.env.JWT_SECRET;
const parsedSessionTtlMs = Number.parseInt(
    process.env.SESSION_TTL_MS || String(12 * 60 * 60 * 1000),
    10
);
const SESSION_TTL_MS =
    Number.isFinite(parsedSessionTtlMs) && parsedSessionTtlMs > 0
        ? parsedSessionTtlMs
        : 12 * 60 * 60 * 1000;
const sessionStore = new BoundedSessionStore({
    ttlMs: SESSION_TTL_MS,
    maxEntries: process.env.SESSION_MAX_ENTRIES || 10_000
});

export const sessionConfig = session({
    secret: process.env.JWT_SECRET || 'dev-session-secret',
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        maxAge: SESSION_TTL_MS,
        sameSite: 'lax',
        secure: process.env.SESSION_COOKIE_SECURE === 'true'
    }
});

export function closeSessionStore() {
    sessionStore.close();
}

export const authenticate = (req, res, next) => {
    if (!req.session.user) {
        return res.redirect(`/account/auto-login?next=${encodeURIComponent(req.originalUrl)}`);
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

// Secondary authentication middleware for sensitive features
export const requireSecondaryAuth = (req, res, next) => {
    // Check if user is logged in
    if (!req.session.user) {
        return res.status(401).json({
            success: false,
            message: 'You must be logged in'
        });
    }

    const secondaryAuth = req.session.secondaryAuth;
    const ONE_HOUR = 60 * 60 * 1000;

    // Check if secondary auth exists and is valid
    const isValid =
        secondaryAuth &&
        secondaryAuth.verified &&
        secondaryAuth.userId === req.session.user.id &&
        Date.now() - secondaryAuth.timestamp < ONE_HOUR;

    if (!isValid) {
        // For API requests, return JSON
        if (req.path.startsWith('/api/')) {
            return res.status(403).json({
                success: false,
                message: 'Secondary authentication required',
                requiresSecondaryAuth: true
            });
        }
        // For page requests, redirect to a prompt or show error
        return res
            .status(403)
            .send(
                '<h1>403 Forbidden</h1><p>Secondary authentication required to access this feature</p>'
            );
    }

    next();
};

export const authenticateWebSocket = (ws, req, next) => {
    try {
        const query = new URLSearchParams(req.url.split('?')[1]);
        const token = query.get('token');

        if (!token) {
            ws.close(4001, 'No token provided');
            return;
        }

        const user = jwt.verify(token, secretKey);
        req.user = user;

        // Roles normally allowed to start streams
        const validRoles = ['ADMIN', 'USER1', 'USER2', 'USER3', 'USER4', 'SECURITY', 'SYSADMIN'];

        // Cameras that should be viewable only by SYSADMIN
        const blockedIPs = [
            '192.168.10.185', // 11.5
            '192.168.10.184', // 9.5
            '192.168.10.124', // 4.8
            '192.168.10.188', // 7.7
            '192.168.10.132' // M5
        ];

        // Extract camera IP robustly: prefer req.params.cameraIP, otherwise find IPv4 in the URL
        let cameraIP = null;
        try {
            if (req.params && req.params.cameraIP) {
                cameraIP = req.params.cameraIP;
            } else {
                const urlPath = req.url || '';
                const ipMatch = urlPath.match(/(\d{1,3}(?:\.\d{1,3}){3})/);
                cameraIP = ipMatch ? ipMatch[0] : null;
            }
        } catch (e) {
            cameraIP = null;
        }

        // If requested camera is in blocked list, only allow SYSADMIN
        if (cameraIP && blockedIPs.includes(cameraIP)) {
            const allowed = user.role === 'SYSADMIN';
            console.log('[WS AUTH] blocked camera request', { cameraIP, role: user.role, allowed });
            if (allowed) {
                return next();
            }
            ws.close(4003, 'Only SYSADMIN allowed for this camera');
            return;
        }

        // Otherwise allow normal roles
        const allowed = validRoles.includes(user.role);
        console.log('[WS AUTH] general camera request', { cameraIP, role: user.role, allowed });
        if (!allowed) {
            ws.close(4003, 'Unauthorized role');
            return;
        }

        next();
    } catch (err) {
        ws.close(4002, 'Invalid token');
    }
};
