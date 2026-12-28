import { randomUUID } from 'node:crypto';
import multer from 'multer';
import express from 'express';
import { authorize } from '../../middlewares/middleware.js';
import {
    getPcAssetSnapshot,
    replacePcAssetSnapshot
} from '../../services/erpmro/pc-assets-store.js';
import { parsePcAssetWorkbook } from '../../services/erpmro/pc-assets-import.js';

const router = express.Router();
const previewLifetimeMs = 15 * 60 * 1000;
const pendingImports = new Map();
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024, files: 1 }
});

function sendUploadError(res, error) {
    if (!(error instanceof multer.MulterError)) return null;
    if (error.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ error: 'File Excel vượt quá giới hạn 10 MB.' });
    }
    return res.status(400).json({ error: 'Chỉ được tải lên một file Excel mỗi lần.' });
}

function receiveWorkbook(req, res, next) {
    upload.single('file')(req, res, (error) => {
        if (!error) return next();
        return sendUploadError(res, error) || next(error);
    });
}

function safeFilename(value) {
    return String(value || 'snapshot.xlsx')
        .replaceAll('\\', '/')
        .split('/')
        .pop()
        .slice(0, 140);
}

function countTypes(rows) {
    return {
        pcCount: rows.filter((row) => row.type === 'PC').length,
        laptopCount: rows.filter((row) => row.type === 'LAPTOP').length
    };
}

function countSites(rows) {
    return {
        pns1Count: rows.filter((row) => row.site === 'PNS1').length,
        pns2Count: rows.filter((row) => row.site === 'PNS2').length
    };
}

function buildPcAssetSearchSuggestions(rows) {
    const suggestions = new Map();
    for (const row of rows) {
        for (const rawValue of [row.site, row.department, row.name, row.model, row.type]) {
            const value = String(rawValue || '').trim();
            if (value) suggestions.set(value.toLocaleLowerCase('vi'), value);
        }
    }
    return [...suggestions.values()].sort((left, right) =>
        left.localeCompare(right, 'vi', { numeric: true, sensitivity: 'base' })
    );
}

function cleanupPreviews() {
    const now = Date.now();
    for (const [token, preview] of pendingImports) {
        if (preview.expiresAt <= now) pendingImports.delete(token);
    }
}

router.get('/pc-assets', async (req, res, next) => {
    try {
        const snapshot = await getPcAssetSnapshot();
        const allRows = snapshot.rows;
        const siteFilter = ['PNS1', 'PNS2'].includes(String(req.query.site || '').toUpperCase())
            ? String(req.query.site).toUpperCase()
            : '';
        const requestedType = String(req.query.type || '').toUpperCase();
        const typeFilter = ['PC', 'LAPTOP', 'UNKNOWN'].includes(requestedType) ? requestedType : '';
        const departmentFilter = String(req.query.department || '').slice(0, 150);
        const search = String(req.query.q || '')
            .trim()
            .slice(0, 120);
        const needle = search.toLocaleLowerCase('vi');
        const rows = allRows.filter((row) => {
            if (siteFilter && row.site !== siteFilter) return false;
            if (typeFilter && (row.type || 'UNKNOWN') !== typeFilter) return false;
            if (departmentFilter && row.department !== departmentFilter) return false;
            if (!needle) return true;
            return [
                row.site,
                row.no,
                row.department,
                row.name,
                row.windows,
                row.model,
                row.specifications,
                row.ram,
                row.monitor,
                row.type,
                row.notes
            ]
                .join(' ')
                .toLocaleLowerCase('vi')
                .includes(needle);
        });
        const departmentRows = siteFilter ? allRows.filter((row) => row.site === siteFilter) : allRows;
        const departments = [...new Set(departmentRows.map((row) => row.department).filter(Boolean))].sort(
            (left, right) => left.localeCompare(right, 'vi', { sensitivity: 'base' })
        );
        const counts = countTypes(rows);
        const departmentCount = new Set(rows.map((row) => row.department).filter(Boolean)).size;
        const importedAt = snapshot.metadata?.importedAt;
        const importedAtLabel = importedAt
            ? new Intl.DateTimeFormat('vi-VN', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                  timeZone: 'Asia/Ho_Chi_Minh'
              }).format(new Date(importedAt))
            : 'Dữ liệu ban đầu từ file Excel';

        return res.render('erpmro/pc-assets', {
            title: 'PC & Laptop',
            layout: 'main',
            erpmroPage: true,
            erpmroPcAssetsPage: true,
            rows,
            allSitesSelected: !siteFilter,
            noTypeSelected: !typeFilter,
            noDepartmentSelected: !departmentFilter,
            sites: ['PNS1', 'PNS2'].map((site) => ({
                name: site,
                selected: site === siteFilter
            })),
            typeOptions: [
                { code: 'PC', name: 'PC', selected: typeFilter === 'PC' },
                { code: 'LAPTOP', name: 'Laptop', selected: typeFilter === 'LAPTOP' },
                { code: 'UNKNOWN', name: 'Chưa phân loại', selected: typeFilter === 'UNKNOWN' }
            ],
            searchSuggestions: buildPcAssetSearchSuggestions(allRows),
            departments: departments.map((name) => ({
                name,
                selected: name === departmentFilter
            })),
            search,
            siteFilter,
            typeFilter,
            departmentFilter,
            totalCount: allRows.length,
            filteredCount: rows.length,
            departmentCount,
            ...counts,
            sourceFilename: snapshot.metadata?.sourceFilename || '',
            importedAtLabel,
            importedAtIso: importedAt || '',
            importedBy: snapshot.metadata?.importedBy || '',
            didImport: req.query.imported === '1',
            canImportSnapshot: ['ADMIN', 'USER1', 'SYSADMIN'].includes(req.user.role)
        });
    } catch (error) {
        return next(error);
    }
});

router.post(
    '/api/pc-assets/preview',
    authorize(['ADMIN', 'USER1', 'SYSADMIN']),
    receiveWorkbook,
    async (req, res) => {
        try {
            if (!req.file)
                return res.status(400).json({ error: 'Hãy chọn file .xlsx để xem trước.' });
            const filename = safeFilename(req.file.originalname);
            if (!/\.xlsx$/i.test(filename)) {
                return res.status(400).json({ error: 'Chỉ hỗ trợ file Excel .xlsx.' });
            }
            const rows = await parsePcAssetWorkbook(req.file.buffer);
            const current = await getPcAssetSnapshot();
            const siteCounts = countSites(rows);
            const previewRows = ['PNS1', 'PNS2'].flatMap((site) =>
                rows.filter((row) => row.site === site).slice(0, 10)
            );
            const token = randomUUID();
            cleanupPreviews();
            pendingImports.set(token, {
                rows,
                filename,
                userId: String(req.user.id),
                expiresAt: Date.now() + previewLifetimeMs,
                inProgress: false
            });
            return res.json({
                token,
                filename,
                rowCount: rows.length,
                currentCount: current.rows.length,
                departmentCount: new Set(rows.map((row) => row.department)).size,
                ...siteCounts,
                ...countTypes(rows),
                previewRows,
                previewRowsTruncated: previewRows.length < rows.length,
                previewRowsPerSite: 10
            });
        } catch (error) {
            if (error.status) return res.status(error.status).json({ error: error.message });
            console.error('[erpmro] PC asset workbook preview failed:', error);
            return res
                .status(500)
                .json({ error: 'Không thể đọc file Excel lúc này. Vui lòng thử lại.' });
        }
    }
);

router.post(
    '/api/pc-assets/replace',
    authorize(['ADMIN', 'USER1', 'SYSADMIN']),
    async (req, res) => {
        const token = String(req.body?.token || '');
        const pending = pendingImports.get(token);
        if (!pending || pending.expiresAt <= Date.now()) {
            pendingImports.delete(token);
            return res
                .status(410)
                .json({ error: 'Phiên xem trước đã hết hạn. Hãy tải file lên lại.' });
        }
        if (pending.userId !== String(req.user.id)) {
            return res.status(403).json({ error: 'Phiên xem trước thuộc tài khoản khác.' });
        }
        if (req.body?.confirmFullReplace !== true) {
            return res
                .status(400)
                .json({ error: 'Hãy xác nhận thay toàn bộ snapshot trước khi nhập.' });
        }
        if (pending.inProgress)
            return res.status(409).json({ error: 'Snapshot này đang được nhập.' });

        pending.inProgress = true;
        try {
            const report = await replacePcAssetSnapshot(
                pending.rows,
                pending.filename,
                req.user.display_name || req.user.username || req.user.id
            );
            pendingImports.delete(token);
            return res.json({ ...report, url: '/management/pc-assets?imported=1' });
        } catch (error) {
            pending.inProgress = false;
            console.error('[erpmro] PC asset snapshot replacement failed:', error);
            return res
                .status(500)
                .json({ error: 'Không thể lưu snapshot. Dữ liệu hiện tại vẫn được giữ nguyên.' });
        }
    }
);

export default router;
