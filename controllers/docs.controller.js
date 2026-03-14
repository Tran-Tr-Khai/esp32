import path from 'path';
import crypto from 'crypto';
import { PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { s3, BUCKET } from '../config/minio.js';
import {
    addAttachment,
    deleteAttachment,
    deleteChapter,
    deleteFolder,
} from '../models/docs.model.js';

// ─── Helpers ──────────────────────────────────────────────────────────────────

const ENDPOINT = (process.env.MINIO_ENDPOINT || 'http://127.0.0.1:9000').replace(/\/$/, '');

function buildObjectKey(originalName) {
    const ext = path.extname(originalName).toLowerCase().replace(/[^a-z0-9.]/g, '');
    return `docs/${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
}

function buildPublicUrl(key) {
    return `${ENDPOINT}/${BUCKET}/${key}`;
}

async function deleteFromMinio(fileUrl) {
    try {
        // Extract key after "/<bucket>/"
        const prefix = `/${BUCKET}/`;
        const idx = fileUrl.indexOf(prefix);
        if (idx === -1) return; // not a MinIO URL, skip
        const key = fileUrl.slice(idx + prefix.length);
        await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key }));
    } catch (err) {
        // Log but don't throw — a missing object should not fail the whole operation
        console.error('[docs] MinIO delete failed for', fileUrl, err.message);
    }
}

async function deleteAllFromMinio(fileUrls) {
    await Promise.all(fileUrls.map(deleteFromMinio));
}

// ─── Controllers ─────────────────────────────────────────────────────────────

export async function uploadAttachment(req, res) {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded.' });

    const chapterId = parseInt(req.body.chapterId, 10);
    if (!chapterId) return res.status(400).json({ error: 'chapterId is required.' });

    const isImage  = req.file.mimetype.startsWith('image/');
    const fileType = isImage ? 'image' : 'pdf';
    const key      = buildObjectKey(req.file.originalname);

    try {
        await s3.send(new PutObjectCommand({
            Bucket:             BUCKET,
            Key:                key,
            Body:               req.file.buffer,
            ContentType:        req.file.mimetype,
            ContentDisposition: 'inline',
        }));

        const fileUrl  = buildPublicUrl(key);
        const title = (req.body.title || '').trim() || null;
        const attachment = await addAttachment(
            chapterId,
            fileType,
            req.file.originalname,
            fileUrl,
            req.file.size,
            title
        );

        res.json(attachment);
    } catch (err) {
        console.error('[docs] uploadAttachment:', err);
        res.status(500).json({ error: 'Upload failed.' });
    }
}

export async function removeAttachment(req, res) {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ error: 'Invalid id.' });

    try {
        const fileUrl = await deleteAttachment(id); // returns file_url
        if (fileUrl) await deleteFromMinio(fileUrl);
        res.json({ success: true });
    } catch (err) {
        console.error('[docs] removeAttachment:', err);
        res.status(500).json({ error: 'Failed to delete attachment.' });
    }
}

export async function removeChapter(req, res) {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ error: 'Invalid id.' });

    try {
        const fileUrls = await deleteChapter(id); // returns file_url[]
        await deleteAllFromMinio(fileUrls);
        res.json({ success: true });
    } catch (err) {
        console.error('[docs] removeChapter:', err);
        res.status(500).json({ error: 'Failed to delete chapter.' });
    }
}

export async function removeFolder(req, res) {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ error: 'Invalid id.' });

    try {
        const fileUrls = await deleteFolder(id); // returns file_url[]
        await deleteAllFromMinio(fileUrls);
        res.json({ success: true });
    } catch (err) {
        console.error('[docs] removeFolder:', err);
        res.status(500).json({ error: 'Failed to delete folder.' });
    }
}
