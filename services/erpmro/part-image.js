import { readFile } from 'node:fs/promises';
import { partImageDirectoryUrl as imageDir } from '../../config/erpmro-storage.config.js';
import { ensureImageVariant, ensureImageVariants } from './image-variants.js';

const partImageFilename = /^(?:UP-)?(?:MRO|WS[1-4])-\d+(?:-\d+)?\.webp$/;

export async function readPartImage(filename, size = 'original') {
    if (!partImageFilename.test(filename)) return null;
    try {
        const path = await ensureImageVariant(imageDir, filename, size);
        return path ? await readFile(path) : null;
    } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
    }
}

export async function preparePartImage(filename) {
    if (!partImageFilename.test(filename)) return false;
    await ensureImageVariants(imageDir, filename);
    return true;
}
