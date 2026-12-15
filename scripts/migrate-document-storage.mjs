import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { documentStorageDirectory } from '../config/erpmro-storage.config.js';
import { closePostgres, query, withTransaction } from '../utils/postgres.js';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const sourceArg = process.argv.find((argument) => argument.startsWith('--source-dir='));
const sourceDirectory = path.resolve(
    sourceArg?.slice('--source-dir='.length) ||
        process.env.ERPMRO_DOCUMENTS_LEGACY_DIR ||
        path.join(projectRoot, 'var', 'erpmro', 'documents')
);
const applyChanges = process.argv.includes('--apply');

function pathWithin(root, relativeKey) {
    const resolvedRoot = path.resolve(root);
    const resolvedPath = path.resolve(resolvedRoot, relativeKey);
    const relative = path.relative(resolvedRoot, resolvedPath);
    if (!relative || relative.startsWith('..' + path.sep) || path.isAbsolute(relative))
        throw new Error('A document storage key points outside its storage root.');
    return resolvedPath;
}

function nextStorageKey(revision) {
    const previousKey = String(revision.storage_key || '').replace(/\\/g, '/');
    const previousName = path.posix.basename(previousKey);
    const extension =
        path.extname(revision.file_name || previousName).toLowerCase() ||
        path.extname(previousName).toLowerCase();
    if (!/^\.(pdf|jpe?g|png|gif|webp)$/i.test(extension))
        throw new Error(`Revision ${revision.id} has an unsupported file extension.`);

    const baseName = /^attachment-\d+\.[a-z0-9]+$/i.test(previousName)
        ? previousName
        : `${revision.id}${extension}`;
    return path.posix.join('revisions', baseName);
}

async function sha256(filename) {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(filename)) hash.update(chunk);
    return hash.digest('hex');
}

async function verifyFile(filename, revision) {
    const info = await stat(filename);
    if (!info.isFile() || info.size !== Number(revision.file_size)) return false;
    if (revision.checksum && (await sha256(filename)) !== revision.checksum) return false;
    return true;
}

async function copyVerified(source, destination, revision) {
    await mkdir(path.dirname(destination), { recursive: true });
    const temporary = `${destination}.${process.pid}.tmp`;
    try {
        await copyFile(source, temporary);
        if (!(await verifyFile(temporary, revision)))
            throw new Error(`Copied file verification failed for revision ${revision.id}.`);
        await rename(temporary, destination);
    } catch (error) {
        await rm(temporary, { force: true }).catch(() => {});
        throw error;
    }
}

async function main() {
    const identity = await query('SELECT current_database() AS database_name');
    const { rows } = await query(
        'SELECT id, storage_key, file_name, file_size, checksum ' +
            'FROM erpmro.documents_revisions ORDER BY id'
    );
    if (!rows.length) {
        console.log('No document revisions found; nothing to migrate.');
        return;
    }

    const plan = rows.map((revision) => ({
        ...revision,
        targetKey: nextStorageKey(revision)
    }));
    const targetKeys = new Set(plan.map((revision) => revision.targetKey));
    if (targetKeys.size !== plan.length)
        throw new Error('Two document revisions resolve to the same target key.');

    let sourceVerified = 0;
    let destinationVerified = 0;
    for (const revision of plan) {
        const destination = pathWithin(documentStorageDirectory, revision.targetKey);
        try {
            if (await verifyFile(destination, revision)) {
                destinationVerified += 1;
                continue;
            }
            throw new Error(`Destination file differs for revision ${revision.id}.`);
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
        }

        const source = pathWithin(sourceDirectory, revision.storage_key);
        if (!(await verifyFile(source, revision)))
            throw new Error(
                `Source file is missing or failed verification for revision ${revision.id}.`
            );
        sourceVerified += 1;
    }

    const changed = plan.filter((revision) => revision.storage_key !== revision.targetKey);
    console.log(
        JSON.stringify({
            database: identity.rows[0].database_name,
            revisions: plan.length,
            sourceFilesVerified: sourceVerified,
            destinationFilesAlreadyVerified: destinationVerified,
            storageKeysToUpdate: changed.length,
            destinationDirectory: documentStorageDirectory,
            apply: applyChanges
        })
    );
    if (!applyChanges) {
        console.log('Dry run only. Pass --apply to copy files and update storage_key values.');
        return;
    }

    for (const revision of plan) {
        const destination = pathWithin(documentStorageDirectory, revision.targetKey);
        try {
            if (await verifyFile(destination, revision)) continue;
            throw new Error(`Destination file differs for revision ${revision.id}.`);
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
        }
        const source = pathWithin(sourceDirectory, revision.storage_key);
        await copyVerified(source, destination, revision);
    }

    await withTransaction(async (client) => {
        const ids = plan.map((revision) => Number(revision.id));
        const locked = await client.query(
            'SELECT id, storage_key FROM erpmro.documents_revisions ' +
                'WHERE id = ANY($1::bigint[]) FOR UPDATE',
            [ids]
        );
        if (locked.rowCount !== plan.length)
            throw new Error('The document revision set changed during migration.');

        const lockedById = new Map(locked.rows.map((row) => [Number(row.id), row.storage_key]));
        for (const revision of changed) {
            if (lockedById.get(Number(revision.id)) !== revision.storage_key)
                throw new Error(`Revision ${revision.id} changed during migration.`);
            const collision = await client.query(
                'SELECT id FROM erpmro.documents_revisions ' +
                    'WHERE storage_key = $1 AND id <> $2',
                [revision.targetKey, revision.id]
            );
            if (collision.rowCount)
                throw new Error(`Target storage key is already used by another revision.`);
            await client.query(
                'UPDATE erpmro.documents_revisions SET storage_key = $2 WHERE id = $1',
                [revision.id, revision.targetKey]
            );
        }
    });

    console.log(
        `Migrated ${changed.length} storage keys; source files were retained as rollback copies.`
    );
}

try {
    await main();
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
} finally {
    await closePostgres();
}
