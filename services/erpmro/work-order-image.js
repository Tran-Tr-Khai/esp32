import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { workOrderImageDirectoryUrl as directory } from '../../config/erpmro-storage.config.js';
import { ensureImageVariant, ensureImageVariants, imageVariantPath } from './image-variants.js';
import { requireSupportedImage } from './image-validation.js';
import { createDomainError } from './domain-error.js';

const validName = /^wo-\d+-\d+-[a-f0-9-]+\.(?:jpg|png|webp)$/;

export async function saveWorkOrderStepImage(buffer, machineId, stepId) {
    if (!/^\d+$/.test(String(machineId)) || !/^\d+$/.test(String(stepId)))
        throw createDomainError('Không tìm thấy bước checklist.', 404);
    const extension = requireSupportedImage(buffer);
    const filename = `wo-${machineId}-${stepId}-${randomUUID()}.${extension}`;
    await mkdir(directory, { recursive: true });
    await writeFile(new URL(filename, directory), buffer, { flag: 'wx' });
    try {
        await ensureImageVariants(directory, filename);
    } catch (error) {
        await removeWorkOrderImage(filename);
        throw error;
    }
    return filename;
}

export async function removeWorkOrderImage(filename) {
    if (!validName.test(filename || '')) return;
    await Promise.all(
        ['original', 'thumb', 'preview'].map((size) =>
            rm(imageVariantPath(directory, filename, size), { force: true })
        )
    );
}

export async function readWorkOrderImage(filename, size = 'preview') {
    if (!validName.test(filename)) return null;
    try {
        const path = await ensureImageVariant(directory, filename, size);
        return path ? await readFile(path) : null;
    } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
    }
}
