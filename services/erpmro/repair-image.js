import { readFile } from 'node:fs/promises';
import { repairImageDirectoryUrl as imageDir } from '../../config/erpmro-storage.config.js';
import { ensureImageVariant, ensureImageVariants } from './image-variants.js';

export async function readRepairImage(filename, size = 'original') {
    if (!/^history-\d+-\d+-[a-f0-9]{12}\.(jpg|png|webp)$/.test(filename)) return null;
    try {
        const path = await ensureImageVariant(imageDir, filename, size);
        return path ? await readFile(path) : null;
    } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
    }
}

export async function prepareRepairImage(filename) {
    if (!/^history-\d+-\d+-[a-f0-9]{12}\.(jpg|png|webp)$/.test(filename)) return false;
    await ensureImageVariants(imageDir, filename);
    return true;
}
