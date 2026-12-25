import { readFile } from 'node:fs/promises';
import { workOrderImageDirectoryUrl as directory } from '../../config/erpmro-storage.config.js';

const validName = /^wo-\d+-\d+-[a-f0-9-]+\.webp$/;

export async function readWorkOrderImage(filename, size = 'preview') {
    if (!validName.test(filename)) return null;
    try {
        return await readFile(
            new URL(
                size === 'thumb' ? filename.replace(/\.webp$/, '.thumb.webp') : filename,
                directory
            )
        );
    } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
    }
}
