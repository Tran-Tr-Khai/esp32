import { randomUUID } from 'node:crypto';
import { mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { machineImageDirectoryUrl as imageDir } from '../../config/erpmro-storage.config.js';
import { ensureImageVariant, ensureImageVariants, imageVariantPath } from './image-variants.js';
import { requireSupportedImage } from './image-validation.js';

export async function saveMachineImage(buffer, machineId) {
    const extension = requireSupportedImage(buffer);
    await mkdir(imageDir, { recursive: true });
    const filename = `${machineId}-${randomUUID()}.${extension}`;
    await writeFile(new URL(filename, imageDir), buffer, { flag: 'wx' });
    try {
        await ensureImageVariants(imageDir, filename);
    } catch (error) {
        await Promise.all(
            ['original', 'thumb', 'preview'].map((size) =>
                rm(imageVariantPath(imageDir, filename, size), { force: true })
            )
        );
        throw error;
    }
    return filename;
}

export async function readMachineImage(filename, size = 'original') {
    if (!/^\d+-[a-f0-9-]+\.(jpg|png|webp)$/.test(filename)) return null;
    try {
        const path = await ensureImageVariant(imageDir, filename, size);
        return path ? await readFile(path) : null;
    } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
    }
}

export async function prepareMachineImage(filename) {
    if (!/^\d+-[a-f0-9-]+\.(jpg|png|webp)$/.test(filename)) return false;
    await ensureImageVariants(imageDir, filename);
    return true;
}
