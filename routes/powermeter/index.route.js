import express from 'express';
var router = express.Router();
import { authenticate } from '../../middlewares/middleware.js';

// Disable cache for all GET requests
router.use((req, res, next) => {
    if (req.method === 'GET') {
        const isApiRequest = req.path.startsWith('/api/');
        if (!isApiRequest) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
        }
    }
    next();
});

// Main powermeter monitoring page
router.get('/', authenticate, (req, res, next) => {
    try {
        res.render('powermeter/index');
    }
    catch (e) {
        console.log(e);
        res.status(500).json({ error: "Internal Server Error" });
    }
});

// API endpoint to get powermeter data
router.get('/api/powermeter-data', authenticate, async (req, res, next) => {
    try {
        // TODO: Implement actual data fetching from database or sensor
        // This is a placeholder that returns mock data
        const mockData = {
            totalPower: 1250.5,
            voltage: 220.3,
            current: 5.68,
            frequency: 50.0,
            powerFactor: 0.92,
            timestamp: new Date().toISOString()
        };
        
        res.json({ success: true, data: mockData });
    }
    catch (e) {
        console.log(e);
        res.status(500).json({ error: "Internal Server Error" });
    }
});

// API endpoint to get historical powermeter data
router.get('/api/powermeter-history', authenticate, async (req, res, next) => {
    try {
        const { from_date, to_date } = req.query;
        
        // TODO: Implement actual historical data fetching
        // This is a placeholder
        res.json({ 
            success: true, 
            data: [],
            message: "Historical data endpoint - to be implemented"
        });
    }
    catch (e) {
        console.log(e);
        res.status(500).json({ error: "Internal Server Error" });
    }
});

export default router;
