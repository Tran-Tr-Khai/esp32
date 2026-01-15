import express from 'express';
import { authenticate, requireSecondaryAuth } from '../../middlewares/middleware.js';

const router = express.Router();

// Apply authentication and secondary auth middleware to all CMS routes
router.use(authenticate);
router.use(requireSecondaryAuth);

// Render the embedded Google Sheet page with tabs
router.get('/', authenticate, (req, res) => {
    res.redirect('/management/energy-kpi');
});

// Removed accidental self-redirect for /maintenance-plan (handled below)

router.get('/energy-kpi', authenticate, (req, res) => {
    const sheetId = process.env.GOOGLE_SHEET_ID2 || '';
    // Allow specifying a sheet tab by gid via query string or env var
    // e.g. /cms?gid=123456789
    const gid = req.query.gid || process.env.GOOGLE_SHEET_GID || '';
    // Optional range like A1, A1:B20 or named range via query
    const range = req.query.range || '';
    // mode=pub will use the published-to-web (pubhtml) view which hides tabs/toolbars (read-only)
    const mode = req.query.mode || 'editor';
    res.render('management/index', { sheetId, gid, range, mode, title: 'Energy KPI' });
});

router.get('/maintenance-plan', authenticate, (req, res) => {
    const sheetId = process.env.GOOGLE_SHEET_ID3 || '';
    const gid = req.query.gid || process.env.GOOGLE_SHEET_GID || '';
    const range = req.query.range || '';
    const mode = req.query.mode || 'editor';
    res.render('management/index', { sheetId, gid, range, mode, title: 'Maintenance Plan' });
});

router.get('/machine-repair', authenticate, (req, res) => {
    const sheetId = process.env.GOOGLE_SHEET_ID4 || '';
    const gid = req.query.gid || process.env.GOOGLE_SHEET_GID || '';
    const range = req.query.range || '';
    const mode = req.query.mode || 'editor';
    res.render('management/index', { sheetId, gid, range, mode, title: 'Machine Repair' });
});
export default router;