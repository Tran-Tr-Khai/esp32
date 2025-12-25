import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import express from 'express';
import { getUserByUserName, getUserById } from '../../models/user_data.model.js';

let router = express.Router();
router.use((req, res, next) => {
    // Chỉ áp dụng cho các route GET không phải là API
    if (req.method === 'GET' && !req.path.startsWith('/api/')) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
    }
    next();
});

router.get('/login', (req, res) => {
    return res.render('account/login.hbs', { layout: false });
});

router.get('/auto-login', (req, res) => {
    let url = req.query.next || '/'; // Default to home if no URL is provided
    return res.render('account/auto_login.hbs', { layout: false, url });
});

router.post('/auto-login', (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        const secretKey = process.env.JWT_SECRET;

        if (!token) {
            return res.status(401).json({ success: false, message: "No token provided" });
        }

        jwt.verify(token, secretKey, (err, decoded) => {
            if (err) {
                return res.status(401).json({ success: false, message: "Invalid token" });
            }

            const user = decoded;

            req.session.user = { id: user.id, username: user.username, role: user.role, display_name: user.display_name };

            res.json({ success: true, user }); // Send user info if valid
        });
    }
    catch (e) {
        return res.status(401).json({ success: false, message: "Error" });
    }
});

// Login route
router.post('/login', async (req, res) => {
    try {
        const { username, password } = req.body;

        if (!username || !password) {
            return res.status(400).json({ message: 'Username and password are required' });
        }

        const users = await getUserByUserName(username);
        if (users.length == 0) {
            return res.status(401).json({ message: 'Account is not exist!' });
        }
        const user = users[0];

        const match = await bcrypt.compare(password, user.password);
        if (!match) {
            return res.status(401).json({ message: 'Invalid username or password' });
        }
        // Generate JWT token
        const token = jwt.sign(
            { id: user.id, username: user.username, role: user.role, display_name: user.display_name },
            process.env.JWT_SECRET,
            { expiresIn: '365day' }
        );

        req.session.user = { id: user.id, username: user.username, role: user.role,  display_name: user.display_name };
        res.status(200).json({ message: 'Login successful', token });
    }
    catch (e) {
        console.error(e);
        return res.status(400).json({ message: "Bad request" });
    }

});

router.post('/logout', (req, res) => {
    // Destroy session if using express-session
    if (req.session) {
        req.session.destroy(err => {
            if (err) {
                return res.status(500).json({ message: "Logout failed" });
            }
            res.clearCookie("connect.sid"); // Clear session cookie
            res.json({ message: "Logout successful" });
        });
    } else {
        res.json({ message: "No active session" });
    }
});

// Secondary authentication for sensitive features (e.g., CMS)
router.post('/verify-secondary-password', async (req, res) => {
    try {
        // Check if user is logged in
        if (!req.session.user) {
            return res.status(401).json({ 
                success: false, 
                message: 'You must be logged in first' 
            });
        }

        const { password } = req.body;

        if (!password) {
            return res.status(400).json({ 
                success: false, 
                message: 'Password is required' 
            });
        }

        // Get user with secondary password
        const user = await getUserById(req.session.user.id);

        if (!user) {
            return res.status(404).json({ 
                success: false, 
                message: 'User not found' 
            });
        }

        // Check if secondary password is set
        if (!user.secondary_password) {
            return res.status(403).json({ 
                success: false, 
                message: 'Secondary authentication not configured for your account. Please contact administrator.' 
            });
        }

        // Verify the secondary password
        const match = await bcrypt.compare(password, user.secondary_password);

        if (!match) {
            return res.status(401).json({ 
                success: false, 
                message: 'Invalid password' 
            });
        }

        // Store secondary auth token in session with timestamp
        req.session.secondaryAuth = {
            verified: true,
            timestamp: Date.now(),
            userId: user.id
        };

        res.status(200).json({ 
            success: true, 
            message: 'Secondary authentication successful' 
        });

    } catch (error) {
        console.error('Secondary auth error:', error);
        return res.status(500).json({ 
            success: false, 
            message: 'Server error during authentication' 
        });
    }
});

// Check if secondary auth is still valid
router.get('/check-secondary-auth', (req, res) => {
    if (!req.session.user) {
        return res.json({ authenticated: false });
    }

    const secondaryAuth = req.session.secondaryAuth;
    
    // Check if secondary auth exists and is less than 1 hour old
    const ONE_HOUR = 60 * 60 * 1000;
    const isValid = secondaryAuth && 
                   secondaryAuth.verified && 
                   secondaryAuth.userId === req.session.user.id &&
                   (Date.now() - secondaryAuth.timestamp) < ONE_HOUR;

    res.json({ 
        authenticated: isValid,
        expiresIn: isValid ? ONE_HOUR - (Date.now() - secondaryAuth.timestamp) : 0
    });
});

router.get('/profile', (req, res) => {
    return res.render('account/profile.hbs');
});

export default router;
