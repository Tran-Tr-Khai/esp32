import { createDomainError } from './domain-error.js';

export function supportedImageExtension(buffer) {
    if (!Buffer.isBuffer(buffer)) return null;
    if (buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'jpg';
    if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png';
    if (buffer.subarray(0, 4).toString() === 'RIFF' && buffer.subarray(8, 12).toString() === 'WEBP')
        return 'webp';
    return null;
}

export function requireSupportedImage(buffer) {
    const extension = supportedImageExtension(buffer);
    if (!extension) throw createDomainError('Chỉ nhận ảnh JPG, PNG hoặc WebP.');
    return extension;
}
