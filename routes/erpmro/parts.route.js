import express from 'express';
import { getPartItems } from '../../models/erpmro/part.model.js';
import { getDatabaseMaintenanceData } from '../../services/erpmro/database-data-source.js';
import { buildPartsCatalog } from '../../services/erpmro/parts-view.js';
import { buildPartUsageHistory } from '../../services/erpmro/parts-usage.js';
import { readPartImage } from '../../services/erpmro/part-image.js';
import {
    createPart,
    previewGooglePartSync,
    syncGoogleParts,
    updatePart
} from '../../services/erpmro/parts-store.js';
import { loadPartsGoogleSheet } from '../../services/erpmro/parts-google-import.js';
import { sendGoogleSheetApiError, sendKnownApiError } from './api-response.js';
import { sendImageVariant } from './image-response.js';

const router = express.Router();

router.post('/api/parts', async (req, res, next) => {
    try {
        const item = await createPart(req.body || {});
        return res.status(201).json({ id: item.id });
    } catch (error) {
        return sendKnownApiError(res, error) || next(error);
    }
});

router.put('/api/parts/:id', async (req, res, next) => {
    try {
        const item = await updatePart(req.params.id, req.body || {});
        return res.json({ id: item.id });
    } catch (error) {
        return sendKnownApiError(res, error) || next(error);
    }
});

router.get('/api/parts/:id/usage-history', async (req, res, next) => {
    try {
        const data = await getDatabaseMaintenanceData();
        const history = buildPartUsageHistory(data, req.params.id, req.query.month);
        if (!history.item) return res.status(404).json({ error: 'Không tìm thấy vật tư.' });
        return res.json({
            id: history.item.id,
            name: history.item.name,
            month: history.month,
            months: history.months,
            totalUses: history.totalUses,
            rows: history.rows
        });
    } catch (error) {
        return next(error);
    }
});

router.get('/api/parts/google-preview', async (req, res) => {
    try {
        const [source, items] = await Promise.all([
            loadPartsGoogleSheet(),
            getPartItems({ includeInactive: true })
        ]);
        const preview = previewGooglePartSync(source.rows, items);
        const pendingRows = preview.rows.filter((row) => row.action !== 'unchanged');
        return res.json({
            fingerprint: source.fingerprint,
            total: preview.total,
            create: preview.create,
            update: preview.update,
            review: preview.review,
            unchanged: preview.unchanged,
            byScope: preview.byScope,
            sample: pendingRows.map(({ model, name, source_scope, source_row, action, issue }) => ({
                model,
                name,
                scope: source_scope,
                sourceRow: source_row,
                issue,
                action
            })),
            more: 0
        });
    } catch (error) {
        return sendGoogleSheetApiError(
            res,
            error,
            'Không thể tải dữ liệu vật tư từ Google Sheets. Vui lòng thử lại.'
        );
    }
});

router.post('/api/parts/google-sync', async (req, res) => {
    try {
        const fingerprint = String(req.body?.fingerprint || '');
        if (!/^[a-f0-9]{64}$/.test(fingerprint))
            return res.status(400).json({ error: 'Hãy xem trước Google Sheet trước khi đồng bộ.' });
        const source = await loadPartsGoogleSheet();
        if (source.fingerprint !== fingerprint)
            return res.status(409).json({
                error: 'Google Sheet đã thay đổi. Hãy xem trước lại trước khi đồng bộ.'
            });
        const report = await syncGoogleParts(source.rows);
        return res.json(report);
    } catch (error) {
        return sendGoogleSheetApiError(
            res,
            error,
            'Không thể đồng bộ dữ liệu vật tư từ Google Sheets. Vui lòng thử lại.'
        );
    }
});

router.get('/parts/images/:filename', async (req, res, next) => {
    try {
        return await sendImageVariant(res, req.params.filename, req.query.size, readPartImage);
    } catch (error) {
        return next(error);
    }
});

router.get('/parts', async (req, res, next) => {
    try {
        const data = await getDatabaseMaintenanceData();
        return res.render('erpmro/parts', {
            title: 'Vật tư bảo trì',
            layout: 'erpmro',
            erpmroPage: true,
            erpmroPartsPage: true,
            ...buildPartsCatalog(data, req.query)
        });
    } catch (error) {
        return next(error);
    }
});

export default router;
