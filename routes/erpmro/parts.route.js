import express from 'express';
import { getDatabaseMaintenanceData } from '../../services/erpmro/database-data-source.js';
import { buildPartsCatalog } from '../../services/erpmro/parts-view.js';
import { buildPartUsageHistory, buildPartsUsage } from '../../services/erpmro/parts-usage.js';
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

function buildEditableParts(data) {
    const usage = buildPartsUsage(data);
    const catalogItems = data.parts_items.map((item) => {
        const codeKey = String(item.code || '')
            .replace(/[^A-Z0-9]/gi, '')
            .toUpperCase();
        return item.source == null && usage.usageByCode.has(codeKey)
            ? { ...item, source: 'repair_history' }
            : item;
    });
    return [...catalogItems, ...usage.repairOnlyItems];
}

router.post('/api/parts', async (req, res, next) => {
    try {
        const data = await getDatabaseMaintenanceData();
        const existingItems = buildEditableParts(data);
        const item = await createPart(req.body || {}, existingItems);
        return res.status(201).json({ id: item.id, code: item.code });
    } catch (error) {
        return sendKnownApiError(res, error) || next(error);
    }
});

router.put('/api/parts/:code', async (req, res, next) => {
    try {
        const data = await getDatabaseMaintenanceData();
        const existingItems = buildEditableParts(data);
        const item = await updatePart(req.params.code, req.body || {}, existingItems);
        return res.json({ id: item.id, code: item.code });
    } catch (error) {
        return sendKnownApiError(res, error) || next(error);
    }
});

router.get('/api/parts/:code/usage-history', async (req, res, next) => {
    try {
        const data = await getDatabaseMaintenanceData();
        const history = buildPartUsageHistory(data, req.params.code, req.query.month);
        if (!history.item) return res.status(404).json({ error: 'Không tìm thấy vật tư.' });
        return res.json({
            code: history.item.code,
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
        const [source, data] = await Promise.all([
            loadPartsGoogleSheet(),
            getDatabaseMaintenanceData()
        ]);
        const preview = previewGooglePartSync(source.rows, data.parts_items);
        const pendingRows = preview.rows.filter((row) => ['create', 'update'].includes(row.action));
        return res.json({
            fingerprint: source.fingerprint,
            total: preview.total,
            create: preview.create,
            update: preview.update,
            review: preview.review,
            unchanged: preview.unchanged,
            byScope: preview.byScope,
            sample: pendingRows.slice(0, 12).map(({ code, name, scope, action }) => ({
                code,
                name,
                scope,
                action
            })),
            more: Math.max(0, pendingRows.length - 12)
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
        const data = await getDatabaseMaintenanceData();
        const report = await syncGoogleParts(source.rows, data.parts_items);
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
