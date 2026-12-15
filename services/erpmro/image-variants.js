import { access, rename, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const pending = new Map();
const variants = {
    thumb: { width: 320, height: 240, quality: 68 },
    preview: { width: 1600, height: 1200, quality: 80 }
};

export function imageVariantPath(directory, filename, size = 'original') {
    if (size === 'original') return new URL(filename, directory);
    if (!variants[size]) return null;
    return new URL(`${filename.replace(/\.[^.]+$/, '')}.${size}.webp`, directory);
}

async function exists(url) {
    try {
        await access(url);
        return true;
    } catch (error) {
        if (error.code === 'ENOENT') return false;
        throw error;
    }
}

async function generate(directory, filename, size) {
    const output = imageVariantPath(directory, filename, size);
    if (await exists(output)) return output;
    const original = imageVariantPath(directory, filename);
    const temp = new URL(`${filename}.${size}.${process.pid}.tmp`, directory);
    const options = variants[size];
    try {
        await sharp(fileURLToPath(original), { limitInputPixels: 50_000_000 })
            .rotate()
            .resize(options.width, options.height, {
                fit: 'inside',
                withoutEnlargement: true
            })
            .webp({ quality: options.quality, effort: 4 })
            .toFile(fileURLToPath(temp));
        await rename(temp, output);
        return output;
    } catch (error) {
        await rm(temp, { force: true });
        throw error;
    }
}

export async function ensureImageVariant(directory, filename, size) {
    if (size === 'original') return imageVariantPath(directory, filename);
    if (!variants[size]) return null;
    const key = `${directory.href}${filename}:${size}`;
    if (!pending.has(key))
        pending.set(
            key,
            generate(directory, filename, size).finally(() => pending.delete(key))
        );
    return pending.get(key);
}

export async function ensureImageVariants(directory, filename) {
    await Promise.all(
        Object.keys(variants).map((size) => ensureImageVariant(directory, filename, size))
    );
}
