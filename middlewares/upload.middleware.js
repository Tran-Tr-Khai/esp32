import multer from 'multer';

const ALLOWED_MIME_TYPES = new Set([
    'image/jpeg', 'image/png', 'image/gif', 'image/webp',
    'application/pdf'
]);

export const upload = multer({
    storage: multer.memoryStorage(),
    defParamCharset: 'utf8', 
    limits: { fileSize: 300 * 1024 * 1024 }, // 300 MB
    fileFilter: (_req, file, cb) => {
        if (ALLOWED_MIME_TYPES.has(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new Error('Invalid file type. Only JPEG, PNG, GIF, WebP and PDF are allowed.'));
        }
    }
});
