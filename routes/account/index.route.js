import bcrypt from 'bcrypt';
import express from 'express';

import {
    authenticate,
    getSecondaryAuthRemainingMs,
    SESSION_COOKIE_NAME
} from '../../middlewares/middleware.js';
import {
    findAccountById,
    findAccountByUsername,
    markAccountLogin
} from '../../models/account.model.js';

const router = express.Router();

router.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api/')) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
    }
    next();
});

router.get('/login', (req, res) => {
    res.render('account/login.hbs', {
        layout: false,
        next: getSafeNextPath(req.query.next)
    });
});

// Compatibility alias for old bookmarks. It does not restore or inspect tokens.
router.get('/auto-login', (req, res) => {
    const next = encodeURIComponent(getSafeNextPath(req.query.next));
    res.redirect(`/account/login?next=${next}`);
});

router.post('/login', async (req, res) => {
    try {
        if (!isSameOrigin(req)) {
            return res.status(403).json({ message: 'Cross-site request rejected' });
        }

        const username = String(req.body?.username || '').trim();
        const password = String(req.body?.password || '');
        const next = getSafeNextPath(req.body?.next);

        if (!username || !password) {
            return res.status(400).json({ message: 'Username and password are required' });
        }

        const user = await findAccountByUsername(username);
        const passwordMatches =
            user?.is_active && (await bcrypt.compare(password, user.password_hash));

        if (!passwordMatches) {
            return res.status(401).json({ message: 'Invalid username or password' });
        }

        await markAccountLogin(user.id);
        await regenerateSession(req);
        req.session.user = toSessionUser(user);
        await saveSession(req);

        return res.status(200).json({
            message: 'Login successful',
            user: req.session.user,
            redirectTo: next
        });
    } catch (error) {
        console.error('[account] Login failed:', error.message);
        return res.status(500).json({ message: 'Unable to sign in' });
    }
});

router.post('/logout', async (req, res) => {
    if (!isSameOrigin(req)) {
        return res.status(403).json({ message: 'Cross-site request rejected' });
    }

    try {
        await destroySession(req);
        res.clearCookie(SESSION_COOKIE_NAME, { httpOnly: true, sameSite: 'lax' });
        return res.json({ message: 'Logout successful' });
    } catch (error) {
        console.error('[account] Logout failed:', error.message);
        return res.status(500).json({ message: 'Logout failed' });
    }
});

router.post('/verify-secondary-password', async (req, res) => {
    try {
        if (!isSameOrigin(req)) {
            return res.status(403).json({
                success: false,
                message: 'Cross-site request rejected'
            });
        }

        if (!req.session.user) {
            return res.status(401).json({
                success: false,
                message: 'You must be logged in first'
            });
        }

        const password = String(req.body?.password || '');
        if (!password) {
            return res.status(400).json({
                success: false,
                message: 'Password is required'
            });
        }

        const user = await findAccountById(req.session.user.id);
        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }

        if (!user.secondary_password_hash) {
            return res.status(403).json({
                success: false,
                message: 'Secondary authentication is not configured for this account'
            });
        }

        if (!(await bcrypt.compare(password, user.secondary_password_hash))) {
            return res.status(401).json({ success: false, message: 'Invalid password' });
        }

        req.session.secondaryAuth = {
            verified: true,
            timestamp: Date.now(),
            userId: user.id
        };
        await saveSession(req);

        return res.status(200).json({
            success: true,
            message: 'Secondary authentication successful'
        });
    } catch (error) {
        console.error('[account] Secondary auth failed:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Server error during authentication'
        });
    }
});

router.get('/check-secondary-auth', (req, res) => {
    if (!req.session.user) {
        return res.json({ authenticated: false });
    }

    const expiresIn = getSecondaryAuthRemainingMs(req.session);

    return res.json({
        authenticated: expiresIn > 0,
        expiresIn
    });
});

router.get('/profile', authenticate, (req, res) => res.render('account/profile.hbs'));

function toSessionUser(user) {
    return {
        id: user.id,
        username: user.username,
        role: user.role,
        display_name: user.display_name
    };
}

function getSafeNextPath(value) {
    const next = String(value || '/');
    return next.startsWith('/') && !next.startsWith('//') ? next : '/';
}

function isSameOrigin(req) {
    const origin = req.get('origin');
    if (!origin) return true;

    try {
        return new URL(origin).host === req.get('host');
    } catch {
        return false;
    }
}

function regenerateSession(req) {
    return new Promise((resolve, reject) => {
        req.session.regenerate((error) => (error ? reject(error) : resolve()));
    });
}

function saveSession(req) {
    return new Promise((resolve, reject) => {
        req.session.save((error) => (error ? reject(error) : resolve()));
    });
}

function destroySession(req) {
    return new Promise((resolve, reject) => {
        if (!req.session) return resolve();
        req.session.destroy((error) => (error ? reject(error) : resolve()));
    });
}

export default router;
