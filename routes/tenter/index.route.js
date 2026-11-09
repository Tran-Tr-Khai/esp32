import express from 'express';
import { authenticate } from '../../middlewares/middleware.js';
import { getTenterSnapshot } from '../../models/tenter.model.js';

const router = express.Router();

router.use(authenticate);

router.get('/api/snapshot', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
        res.json(await getTenterSnapshot());
    } catch (error) {
        console.error('[Tenter] Snapshot failed:', error.message);
        res.status(503).json({ error: 'Tenter history unavailable' });
    }
});

router.get('/', (req, res) => {
    // Keep old mock links from becoming a second Tenter entry point now that
    // the page always uses the realtime collector and PostgreSQL history.
    if (Object.prototype.hasOwnProperty.call(req.query, 'mock')) {
        return res.redirect('/tenter');
    }
    res.render('tenter/index');
});

export default router;
