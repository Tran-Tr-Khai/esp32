import jwt from 'jsonwebtoken';
import session from 'express-session';

const secretKey = process.env.JWT_SECRET;

export const sessionConfig = session({
    secret: process.env.JWT_SECRET,
    resave: false,
    saveUninitialized: true,
});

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
            return res.status(403).send('<h1>403 Forbidden</h1><p>You do not have permission to access this page</p>');
        }
        next();
    };
};

export const authenticateWebSocket = (ws, req, next) => {
    try {
        const query = new URLSearchParams(req.url.split('?')[1]);
        const token = query.get('token');

        if (!token) {
            ws.close(4001, "No token provided");
            return;
        }

        const user = jwt.verify(token, secretKey);
        req.user = user;

        const validRoles = ['ADMIN', 'USER1', 'USER2', 'USER3', 'USER4', 'SECURITY'];
        if (!validRoles.includes(user.role)) {
            ws.close(4003, "Unauthorized role");
            return;
        }

        next();
    } catch (err) {
        ws.close(4002, "Invalid token");
    }
};