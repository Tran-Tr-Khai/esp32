import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { erpmroDataDirectory } from '../../config/erpmro-storage.config.js';
import { readJsonFile, updateJsonFile } from './json-file-store.js';

const snapshotUrl = pathToFileURL(path.join(erpmroDataDirectory, 'pc-assets-snapshot.json'));
const seedUrl = new URL('../../data/pc-assets-seed.json', import.meta.url);
const seedSnapshot = JSON.parse(await readFile(seedUrl, 'utf8'));

export async function getPcAssetSnapshot() {
    const snapshot = await readJsonFile(snapshotUrl, () => seedSnapshot);
    return {
        metadata: snapshot.metadata || seedSnapshot.metadata,
        rows: Array.isArray(snapshot.rows)
            ? snapshot.rows.map((row) => ({
                  ...row,
                  site: row.site === 'PNS1' ? 'PNS1' : 'PNS2'
              }))
            : []
    };
}

export function replacePcAssetSnapshot(rows, sourceFilename, uploadedBy) {
    const metadata = {
        sourceFilename,
        importedAt: new Date().toISOString(),
        importedBy: String(uploadedBy || '').slice(0, 100)
    };

    return updateJsonFile(
        snapshotUrl,
        () => seedSnapshot,
        (snapshot) => {
            snapshot.metadata = metadata;
            snapshot.rows = rows;
            return { metadata, rowCount: rows.length };
        }
    );
}
