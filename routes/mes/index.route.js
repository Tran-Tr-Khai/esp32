import express from 'express';
import { authenticate, authorize } from '../../middlewares/middleware.js';
import { groups } from './groups.js';

const router = express.Router();
router.use(authenticate, authorize(['ADMIN', 'SYSADMIN']));
router.get('/', (_req, res) => {
    res.render('mes/index', { mesPage: true, pageTitle: 'MES PNS', groups });
});
router.use('/files', express.static('public/MES PNS', {
    index: false,
    redirect: false,
    setHeaders: res => res.setHeader('Cache-Control', 'private, no-store')
}));

// Older slide exports use lowercase extensions on case-sensitive filesystems.
router.get('/files/:filename', (req, res, next) => {
    const match = /^(Slide[0-9]+)\.PNG$/.exec(req.params.filename);
    if (!match) return next();
    res.sendFile(match[1] + '.png', {
        root: 'public/MES PNS',
        headers: { 'Cache-Control': 'private, no-store' }
    });
});

export default router;
