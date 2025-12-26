import express from 'express';
import { getWaterAnalytics, getROChemicalEfficiencyByRefill } from '../../models/water.model.js';
import { authenticate, requireSecondaryAuth } from '../../middlewares/middleware.js';

const router = express.Router();

// Apply authentication and secondary auth middleware to all CMS routes
router.use(authenticate);
router.use(requireSecondaryAuth);

// Render the embedded Google Sheet page with tabs
router.get('/', (req, res) => {
    const sheetId = process.env.GOOGLE_SHEET_ID || '';
    // Allow specifying a sheet tab by gid via query string or env var
    // e.g. /cms?gid=123456789
    const gid = req.query.gid || process.env.GOOGLE_SHEET_GID || '';
    // Optional range like A1, A1:B20 or named range via query
    const range = req.query.range || '';
    // mode=pub will use the published-to-web (pubhtml) view which hides tabs/toolbars (read-only)
    const mode = req.query.mode || 'editor';
    res.render('cms/embed_sheet', { sheetId, gid, range, mode });
});

// API: Get water analytics data
router.get('/api/water-analytics', async (req, res) => {
    try {
        const { fromDate, toDate } = req.query;
        
        // Default to last 90 days to ensure we capture recent data even with sparse inputs
        const to = toDate || new Date().toISOString().split('T')[0];
        const from = fromDate || new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
        
        const analytics = await getWaterAnalytics(from, to);
        res.json(analytics);
    } catch (error) {
        console.error('Error fetching water analytics:', error);
        res.status(500).json({ 
            error: 'Failed to fetch water analytics', 
            message: error.message 
        });
    }
});

// API: Get RO chemical efficiency by refill events
router.get('/api/ro-efficiency-refill', async (req, res) => {
    try {
        const data = await getROChemicalEfficiencyByRefill();
        res.json(data);
    } catch (error) {
        console.error('Error fetching RO efficiency by refill:', error);
        res.status(500).json({ 
            error: 'Failed to fetch efficiency data', 
            message: error.message 
        });
    }
});

export default router;
