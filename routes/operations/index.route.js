import express from 'express';
const router = express.Router();
import { authenticate } from '../../middlewares/middleware.js';

// Disable caching for GET HTML views under this router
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

router.get('/', authenticate, (req, res) => {
    try {
        res.render('operations/index.hbs');
    } catch (e) {
        console.error('Render operations view error', e);
        res.status(500).send('Internal Server Error');
    }
});

export default router;
