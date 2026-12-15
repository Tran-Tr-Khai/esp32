import multer from 'multer';

const maxImageSize = 5 * 1024 * 1024;
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxImageSize }
});

export function receiveImage(fieldName) {
    return (req, res, next) =>
        upload.single(fieldName)(req, res, (error) => {
            if (!error) return next();
            if (!(error instanceof multer.MulterError)) return next(error);

            const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
            const message =
                error.code === 'LIMIT_FILE_SIZE' ? 'Ảnh vượt quá 5 MB.' : 'Không thể tải ảnh lên.';
            return res.status(status).send(message);
        });
}
