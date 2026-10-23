import express from 'express';
import { authenticate } from '../../middlewares/middleware.js';
import { buildNotesExtensionArchive } from '../../services/notes-extension-archive.js';
import {
    createNote,
    deleteNote,
    getNoteById,
    listNotes,
    syncNotesSchema,
    updateNote,
    validateNoteInput,
    normalizeNoteSearch
} from '../../models/notes.model.js';

const router = express.Router();
router.use(authenticate);

let schemaReadyPromise;

function ensureNotesSchema() {
    if (!schemaReadyPromise) {
        schemaReadyPromise = syncNotesSchema().catch((error) => {
            schemaReadyPromise = null;
            throw error;
        });
    }

    return schemaReadyPromise;
}

function parseNoteId(value) {
    const id = Number.parseInt(value, 10);
    return Number.isInteger(id) && id > 0 ? id : null;
}

function handleError(res, operation, error) {
    console.error(`[notes] ${operation}:`, error);
    return res.status(500).json({ error: 'Unable to process the note request.' });
}

router.use(async (req, res, next) => {
    try {
        await ensureNotesSchema();
        next();
    } catch (error) {
        console.error('[notes] Schema sync failed:', error);
        if (req.path.startsWith('/api/')) {
            return res.status(503).json({ error: 'Notes database is unavailable.' });
        }
        return res.status(503).render('error', { message: 'Notes database is unavailable.' });
    }
});

router.get('/', (_req, res) => {
    res.render('notes/index', { title: 'Notes', notesPage: true });
});

router.get('/download/chatgpt-extension', async (_req, res) => {
    try {
        const archive = await buildNotesExtensionArchive();
        res.set('Cache-Control', 'no-store');
        return res.attachment('task-notes-chatgpt-capture.zip').send(archive);
    } catch (error) {
        return handleError(res, 'GET /download/chatgpt-extension', error);
    }
});

router.get('/api/notes', async (req, res) => {
    const filters = normalizeNoteSearch({
        query: req.query.query,
        date: req.query.date
    });

    if (req.query.date && filters.date !== String(req.query.date).trim()) {
        return res.status(400).json({ error: 'Invalid date filter.' });
    }

    try {
        const notes = await listNotes(filters);
        return res.json({ notes });
    } catch (error) {
        return handleError(res, 'GET /api/notes', error);
    }
});

router.get('/api/notes/:id', async (req, res) => {
    const id = parseNoteId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid note id.' });

    try {
        const note = await getNoteById(id);
        if (!note) return res.status(404).json({ error: 'Note not found.' });
        return res.json(note);
    } catch (error) {
        return handleError(res, 'GET /api/notes/:id', error);
    }
});

router.post('/api/notes', async (req, res) => {
    const validation = validateNoteInput(req.body);
    if (!validation.valid) return res.status(400).json({ error: validation.error });

    try {
        const note = await createNote(validation.value);
        return res.status(201).json(note);
    } catch (error) {
        return handleError(res, 'POST /api/notes', error);
    }
});

router.put('/api/notes/:id', async (req, res) => {
    const id = parseNoteId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid note id.' });

    const validation = validateNoteInput(req.body);
    if (!validation.valid) return res.status(400).json({ error: validation.error });

    try {
        const note = await updateNote(id, validation.value);
        if (!note) return res.status(404).json({ error: 'Note not found.' });
        return res.json(note);
    } catch (error) {
        return handleError(res, 'PUT /api/notes/:id', error);
    }
});

router.delete('/api/notes/:id', async (req, res) => {
    const id = parseNoteId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid note id.' });

    try {
        const deleted = await deleteNote(id);
        if (!deleted) return res.status(404).json({ error: 'Note not found.' });
        return res.json({ success: true });
    } catch (error) {
        return handleError(res, 'DELETE /api/notes/:id', error);
    }
});

export default router;
