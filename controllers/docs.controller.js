import path from 'path';
import crypto from 'crypto';
import { PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { s3, BUCKET } from '../config/minio.js';
import {
    addAttachment,
    deleteAttachment,
    deleteChapter,
    deleteFolder,
    getAttachment,
    updateAttachmentFile,
} from '../models/docs.model.js';
import {
    getPdfPageCount,
    insertPdfPages,
    deletePdfPages,
} from '../utils/pdf-proc.js';

// ─── Helpers ──────────────────────────────────────────────────────────────────

const PUBLIC_ENDPOINT = (process.env.MINIO_PUBLIC_URL || process.env.MINIO_ENDPOINT || '').replace(/\/$/, '');

function buildObjectKey(originalName) {
    const ext = path.extname(originalName).toLowerCase().replace(/[^a-z0-9.]/g, '');
    return `attachments/${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
}

function buildPublicUrl(key) {
    return `${PUBLIC_ENDPOINT}/${BUCKET}/${key}`;
}

async function deleteFromMinio(fileUrl) {
    try {
        // Extract key after "/<bucket>/" — works with both public and internal URLs
        const prefix = `/${BUCKET}/`;
        const idx = fileUrl.indexOf(prefix);
        if (idx === -1) return; // not a MinIO URL, skip
        const key = fileUrl.slice(idx + prefix.length);
        await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key }));
    } catch (err) {
        console.error('[docs] MinIO delete failed for', fileUrl, err.message);
    }
}

async function deleteAllFromMinio(fileUrls) {
    await Promise.all(fileUrls.map(deleteFromMinio));
}

/**
 * Download a file to a Buffer by fetching its public HTTP URL directly.
 * This avoids any S3 credential issues when MinIO is behind a reverse proxy.
 */
async function downloadFromMinio(fileUrl) {
    const { default: https } = await import(fileUrl.startsWith('https') ? 'https' : 'http');
    return new Promise((resolve, reject) => {
        https.get(fileUrl, (res) => {
            if (res.statusCode !== 200) {
                res.resume();
                return reject(new Error(`HTTP ${res.statusCode} fetching file: ${fileUrl}`));
            }
            const chunks = [];
            res.on('data', chunk => chunks.push(chunk));
            res.on('end', () => resolve(Buffer.concat(chunks)));
            res.on('error', reject);
        }).on('error', reject);
    });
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

        const fileUrl    = buildPublicUrl(key);
        const title      = (req.body.title || '').trim() || null;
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
        await deleteFromMinio(buildPublicUrl(key));
        console.error('[docs] uploadAttachment:', err);
        res.status(500).json({ error: 'Upload failed.' });
    }
}

export async function removeAttachment(req, res) {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ error: 'Invalid id.' });

    try {
        const fileUrl = await deleteAttachment(id);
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
        const fileUrls = await deleteChapter(id);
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
        const fileUrls = await deleteFolder(id);
        await deleteAllFromMinio(fileUrls);
        res.json({ success: true });
    } catch (err) {
        console.error('[docs] removeFolder:', err);
        res.status(500).json({ error: 'Failed to delete folder.' });
    }
}

// ─── PDF Page Management ──────────────────────────────────────────────────────

export async function getPdfPagesHandler(req, res) {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ error: 'Invalid id.' });
    try {
        const attachment = await getAttachment(id);
        if (!attachment) return res.status(404).json({ error: 'Attachment not found.' });
        if (attachment.file_type !== 'pdf')
            return res.status(400).json({ error: 'Not a PDF attachment.' });

        const pdfBuffer = await downloadFromMinio(attachment.file_url);
        const pageCount = await getPdfPageCount(pdfBuffer);
        res.json({ id, pageCount, fileName: attachment.file_name, title: attachment.title });
    } catch (err) {
        console.error('[docs] getPdfPages:', err);
        res.status(500).json({ error: 'Failed to get page count.' });
    }
}

export async function insertPdfPagesHandler(req, res) {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ error: 'Invalid id.' });
    if (!req.file) return res.status(400).json({ error: 'No PDF file uploaded.' });

    const insertAfterPage = parseInt(req.body.insertAfterPage, 10);
    if (isNaN(insertAfterPage) || insertAfterPage < 0)
        return res.status(400).json({ error: 'insertAfterPage must be a non-negative integer.' });

    try {
        const attachment = await getAttachment(id);
        if (!attachment) return res.status(404).json({ error: 'Attachment not found.' });
        if (attachment.file_type !== 'pdf')
            return res.status(400).json({ error: 'Not a PDF attachment.' });

        const baseBuffer = await downloadFromMinio(attachment.file_url);
        const newBuffer  = await insertPdfPages(baseBuffer, req.file.buffer, insertAfterPage);

        const key = buildObjectKey(attachment.file_name);
        await s3.send(new PutObjectCommand({
            Bucket: BUCKET, Key: key, Body: newBuffer,
            ContentType: 'application/pdf', ContentDisposition: 'inline',
        }));
        const newUrl = buildPublicUrl(key);

        let updated;
        try {
            updated = await updateAttachmentFile(id, newUrl, newBuffer.length, attachment.file_url);
        } catch (error) {
            await deleteFromMinio(newUrl);
            throw error;
        }
        if (!updated) {
            await deleteFromMinio(newUrl);
            return res.status(409).json({ error: 'Attachment changed; please reload and retry.' });
        }
        await deleteFromMinio(attachment.file_url);

        const pageCount = await getPdfPageCount(newBuffer);
        res.json({ success: true, fileUrl: newUrl, pageCount });
    } catch (err) {
        console.error('[docs] insertPdfPages:', err);
        res.status(500).json({ error: err.message || 'Failed to insert pages.' });
    }
}

export async function deletePdfPagesHandler(req, res) {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ error: 'Invalid id.' });

    const pagesParam = String(req.body.pages || '');
    const pageNumbers = pagesParam
        .split(',')
        .map(s => parseInt(s.trim(), 10))
        .filter(n => Number.isInteger(n) && n > 0);
    if (!pageNumbers.length)
        return res.status(400).json({ error: 'pages is required (comma-separated 1-based page numbers).' });

    try {
        const attachment = await getAttachment(id);
        if (!attachment) return res.status(404).json({ error: 'Attachment not found.' });
        if (attachment.file_type !== 'pdf')
            return res.status(400).json({ error: 'Not a PDF attachment.' });

        const baseBuffer = await downloadFromMinio(attachment.file_url);
        const newBuffer  = await deletePdfPages(baseBuffer, pageNumbers);

        const key = buildObjectKey(attachment.file_name);
        await s3.send(new PutObjectCommand({
            Bucket: BUCKET, Key: key, Body: newBuffer,
            ContentType: 'application/pdf', ContentDisposition: 'inline',
        }));
        const newUrl = buildPublicUrl(key);

        let updated;
        try {
            updated = await updateAttachmentFile(id, newUrl, newBuffer.length, attachment.file_url);
        } catch (error) {
            await deleteFromMinio(newUrl);
            throw error;
        }
        if (!updated) {
            await deleteFromMinio(newUrl);
            return res.status(409).json({ error: 'Attachment changed; please reload and retry.' });
        }
        await deleteFromMinio(attachment.file_url);

        const pageCount = await getPdfPageCount(newBuffer);
        res.json({ success: true, fileUrl: newUrl, pageCount });
    } catch (err) {
        console.error('[docs] deletePdfPages:', err);
        res.status(500).json({ error: err.message || 'Failed to delete pages.' });
    }
}
