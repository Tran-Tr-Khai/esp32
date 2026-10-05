import express from 'express';
import multer from 'multer';
import { authenticate } from '../../middlewares/middleware.js';
import { upload } from '../../middlewares/upload.middleware.js';
import {
    uploadAttachment,
    removeAttachment,
    removeChapter,
    removeFolder,
    getPdfPagesHandler,
    insertPdfPagesHandler,
    deletePdfPagesHandler,
} from '../../controllers/docs.controller.js';
import {
    getTeams, getTeam,
    getFoldersByTeam, getFolder, getFolderContents,
    createFolder, renameFolder,
    getChapter, createChapter, updateChapter,
    updateAttachmentTitle, reorderAttachments,
    search, getBreadcrumbs,
    syncDocsSchema,
} from '../../models/docs.model.js';

// Auto-create tables on first load (idempotent). Keep retrying in the
// background if SQL Server is still starting up; this must not delay the app.
const DOCS_SCHEMA_RETRY_MS = 15_000;
let docsSchemaRetryTimer = null;
let docsSchemaRetryStopped = false;

async function ensureDocsSchema() {
    if (docsSchemaRetryStopped) return;
    try {
        await syncDocsSchema();
        if (docsSchemaRetryTimer) clearTimeout(docsSchemaRetryTimer);
        docsSchemaRetryTimer = null;
    } catch (error) {
        if (docsSchemaRetryStopped) return;
        console.error(`[docs] Schema sync failed: ${error.message}`);
        if (!docsSchemaRetryTimer) {
            docsSchemaRetryTimer = setTimeout(() => {
                docsSchemaRetryTimer = null;
                void ensureDocsSchema();
            }, DOCS_SCHEMA_RETRY_MS);
            docsSchemaRetryTimer.unref?.();
        }
    }
}

void ensureDocsSchema();

export function stopDocsSchemaRetry() {
    docsSchemaRetryStopped = true;
    if (docsSchemaRetryTimer) clearTimeout(docsSchemaRetryTimer);
    docsSchemaRetryTimer = null;
}

// ─── Router ───────────────────────────────────────────────────────────────────

const router = express.Router();
router.use(authenticate);

// ── Redirect /docs → first team ─────────────────────────────────────────────
router.get('/', async (req, res) => {
    try {
        const teams = await getTeams();
        if (teams.length) return res.redirect(`/docs/team/${teams[0].id}`);
        res.status(404).render('error', { message: 'No document teams configured.' });
    } catch (err) {
        console.error('[docs] GET /:', err);
        res.status(500).render('error', { message: 'Failed to load documents.' });
    }
});

// ── Page: Browse by team ──────────────────────────────────────────────────────
router.get('/team/:teamId', async (req, res) => {
    const teamId = parseInt(req.params.teamId, 10);
    if (!teamId) return res.status(400).render('error', { message: 'Invalid team.' });

    try {
        const [team, folders] = await Promise.all([
            getTeam(teamId),
            getFoldersByTeam(teamId)
        ]);

        if (!team) return res.status(404).render('error', { message: 'Team not found.' });

        res.render('docs/browse', {
            title: `Docs – ${team.name}`,
            team,
            foldersJson:       JSON.stringify(folders),
            currentFolderId:   null,
            currentChapterId:  null,
            breadcrumbs:       [{ name: team.name, url: `/docs/team/${team.id}`, isTeam: true }],
            contents:          null,
            chapter:           null
        });
    } catch (err) {
        console.error('[docs] GET /team/:id:', err);
        res.status(500).render('error', { message: 'Failed to load team.' });
    }
});

// ── Page: Browse folder ───────────────────────────────────────────────────────
router.get('/folder/:folderId', async (req, res) => {
    const folderId = parseInt(req.params.folderId, 10);
    if (!folderId) return res.status(400).render('error', { message: 'Invalid folder.' });

    try {
        const folder = await getFolder(folderId);
        if (!folder) return res.status(404).render('error', { message: 'Folder not found.' });

        const [folders, contents, crumbs] = await Promise.all([
            getFoldersByTeam(folder.team_id),
            getFolderContents(folderId),
            getBreadcrumbs(folderId)
        ]);

        const breadcrumbs = [
            { name: folder.team_name, url: `/docs/team/${folder.team_id}`, isTeam: true },
            ...crumbs.map(c => ({ name: c.name, url: `/docs/folder/${c.id}` }))
        ];

        res.render('docs/browse', {
            title: `Docs – ${folder.name}`,
            team:  { id: folder.team_id, name: folder.team_name, icon: folder.team_icon },
            foldersJson:      JSON.stringify(folders),
            currentFolderId:  folderId,
            currentChapterId: null,
            breadcrumbs,
            contents,
            chapter: null
        });
    } catch (err) {
        console.error('[docs] GET /folder/:id:', err);
        res.status(500).render('error', { message: 'Failed to load folder.' });
    }
});

// ── Page: Chapter view ────────────────────────────────────────────────────────
router.get('/chapter/:chapterId', async (req, res) => {
    const chapterId = parseInt(req.params.chapterId, 10);
    const attachmentId = parseInt(req.query.attachmentId, 10);
    if (!chapterId) return res.status(400).render('error', { message: 'Invalid chapter.' });

    try {
        const chapter = await getChapter(chapterId);
        if (!chapter) return res.status(404).render('error', { message: 'Chapter not found.' });

        const [folders, crumbs] = await Promise.all([
            getFoldersByTeam(chapter.team_id),
            getBreadcrumbs(chapter.folder_id)
        ]);

        const selectedPdf = Number.isInteger(attachmentId)
            ? chapter.pdfs.find(pdf => pdf.id === attachmentId) || chapter.pdfs[0] || null
            : chapter.pdfs[0] || null;

        const breadcrumbs = [
            { name: chapter.team_name, url: `/docs/team/${chapter.team_id}`, isTeam: true },
            ...crumbs.map(c => ({ name: c.name, url: `/docs/folder/${c.id}` })),
            { name: chapter.title, url: `/docs/chapter/${chapter.id}`, isChapter: true }
        ];

        res.render('docs/browse', {
            title: `Docs – ${chapter.title}`,
            team:  { id: chapter.team_id, name: chapter.team_name, icon: chapter.team_icon },
            foldersJson:      JSON.stringify(folders),
            currentFolderId:  chapter.folder_id,
            currentChapterId: chapterId,
            currentAttachmentId: selectedPdf ? selectedPdf.id : null,
            breadcrumbs,
            contents: null,
            chapter,
            selectedPdf
        });
    } catch (err) {
        console.error('[docs] GET /chapter/:id:', err);
        res.status(500).render('error', { message: 'Failed to load chapter.' });
    }
});

// ─── API ──────────────────────────────────────────────────────────────────────

// Chapters by folder (used by chapter-view ToC)
router.get('/api/folders/:folderId/chapters', async (req, res) => {
    const folderId = parseInt(req.params.folderId, 10);
    if (!folderId) return res.status(400).json({ error: 'Invalid folderId.' });
    try {
        const contents = await getFolderContents(folderId);
        res.json(contents.chapters);
    } catch (err) {
        console.error('[docs] GET /api/folders/:id/chapters:', err);
        res.status(500).json({ error: 'Failed to load chapters.' });
    }
});

// Search
router.get('/api/search', async (req, res) => {
    const q = (req.query.q || '').trim();
    if (!q || q.length < 2) return res.json([]);
    try {
        const results = await search(q);
        res.json(results);
    } catch (err) {
        console.error('[docs] GET /api/search:', err);
        res.status(500).json({ error: 'Search failed.' });
    }
});

// Create folder
router.post('/api/folders', async (req, res) => {
    const { name, teamId, parentFolderId } = req.body;
    if (!name || !name.trim() || !teamId) {
        return res.status(400).json({ error: 'name and teamId are required.' });
    }
    try {
        const folder = await createFolder(name.trim(), parseInt(teamId, 10), parentFolderId ? parseInt(parentFolderId, 10) : null);
        res.json(folder);
    } catch (err) {
        console.error('[docs] POST /api/folders:', err);
        res.status(500).json({ error: 'Failed to create folder.' });
    }
});

// Rename folder
router.put('/api/folders/:id', async (req, res) => {
    const id   = parseInt(req.params.id, 10);
    const name = (req.body.name || '').trim();
    if (!id || !name) return res.status(400).json({ error: 'id and name are required.' });
    try {
        await renameFolder(id, name);
        res.json({ success: true });
    } catch (err) {
        console.error('[docs] PUT /api/folders/:id:', err);
        res.status(500).json({ error: 'Failed to rename folder.' });
    }
});

// Delete folder (controller handles MinIO cleanup)
router.delete('/api/folders/:id', removeFolder);

// Create chapter
router.post('/api/chapters', async (req, res) => {
    const { title, description, folderId } = req.body;
    if (!title || !title.trim() || !folderId) {
        return res.status(400).json({ error: 'title and folderId are required.' });
    }
    try {
        const chapter = await createChapter(title.trim(), description || '', parseInt(folderId, 10));
        res.json(chapter);
    } catch (err) {
        console.error('[docs] POST /api/chapters:', err);
        res.status(500).json({ error: 'Failed to create chapter.' });
    }
});

// Update chapter
router.put('/api/chapters/:id', async (req, res) => {
    const id    = parseInt(req.params.id, 10);
    const { title, description } = req.body;
    if (!id || !title || !title.trim()) {
        return res.status(400).json({ error: 'id and title are required.' });
    }
    try {
        await updateChapter(id, title.trim(), description || '');
        res.json({ success: true });
    } catch (err) {
        console.error('[docs] PUT /api/chapters/:id:', err);
        res.status(500).json({ error: 'Failed to update chapter.' });
    }
});

// Delete chapter (controller handles MinIO cleanup)
router.delete('/api/chapters/:id', removeChapter);

// Upload attachment (controller streams to MinIO)
router.post('/api/attachments', upload.single('file'), uploadAttachment);

// Reorder attachments (must be before /:id to avoid param clash)
router.put('/api/attachments/reorder', async (req, res) => {
    const items = req.body.items;
    if (!Array.isArray(items) || !items.length)
        return res.status(400).json({ error: 'items array is required.' });
    for (const item of items) {
        if (!Number.isInteger(item.id) || !Number.isInteger(item.sort_order))
            return res.status(400).json({ error: 'Each item must have integer id and sort_order.' });
    }
    try {
        await reorderAttachments(items);
        res.json({ success: true });
    } catch (err) {
        console.error('[docs] PUT /api/attachments/reorder:', err);
        res.status(500).json({ error: 'Failed to reorder attachments.' });
    }
});

// Rename attachment title
router.put('/api/attachments/:id', async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const title = (req.body.title || '').trim();
    if (!id || !title) return res.status(400).json({ error: 'id and title are required.' });
    try {
        const attachment = await updateAttachmentTitle(id, title);
        if (!attachment) return res.status(404).json({ error: 'Attachment not found.' });
        res.json(attachment);
    } catch (err) {
        console.error('[docs] PUT /api/attachments/:id:', err);
        res.status(500).json({ error: 'Failed to rename attachment.' });
    }
});

// Delete attachment (controller handles MinIO cleanup)
router.delete('/api/attachments/:id', removeAttachment);

// ─── PDF Page Management ─────────────────────────────────────────────────────

// Get page count for a PDF attachment
router.get('/api/attachments/:id/pages', getPdfPagesHandler);

// Insert pages from an uploaded PDF into an existing PDF attachment
router.post('/api/attachments/:id/pages/insert', upload.single('file'), insertPdfPagesHandler);

// Delete specific pages from a PDF attachment (body: { pages: "1,3,5" })
router.delete('/api/attachments/:id/pages', deletePdfPagesHandler);

// Multer error handler
router.use((err, _req, res, _next) => {
    if (err instanceof multer.MulterError || (err.message && err.message.includes('Invalid file type'))) {
        return res.status(400).json({ error: err.message });
    }
    console.error('[docs] Unhandled error:', err);
    res.status(500).json({ error: 'Internal server error.' });
});

export default router;
