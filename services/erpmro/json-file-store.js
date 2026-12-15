import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const writeQueues = new Map();

function cloneFallback(fallback) {
    return typeof fallback === 'function' ? fallback() : structuredClone(fallback);
}

export async function readJsonFile(fileUrl, fallback) {
    try {
        return JSON.parse(await readFile(fileUrl, 'utf8'));
    } catch (error) {
        if (error.code === 'ENOENT') return cloneFallback(fallback);
        throw error;
    }
}

export async function writeJsonFile(fileUrl, value) {
    const filename = fileURLToPath(fileUrl);
    const temporaryFile = `${filename}.${process.pid}.${randomUUID()}.tmp`;
    await mkdir(dirname(filename), { recursive: true });

    try {
        await writeFile(temporaryFile, `${JSON.stringify(value, null, 2)}\n`, {
            encoding: 'utf8',
            flag: 'wx'
        });
        await rename(temporaryFile, filename);
    } catch (error) {
        await unlink(temporaryFile).catch(() => {});
        throw error;
    }
}

export function updateJsonFile(fileUrl, fallback, update, { shouldWrite = () => true } = {}) {
    const key = fileURLToPath(fileUrl);
    const previousWrite = writeQueues.get(key) || Promise.resolve();
    const operation = previousWrite
        .catch(() => {})
        .then(async () => {
            const value = await readJsonFile(fileUrl, fallback);
            const result = await update(value);
            if (shouldWrite(result, value)) await writeJsonFile(fileUrl, value);
            return result;
        });

    writeQueues.set(
        key,
        operation.catch(() => {})
    );
    return operation;
}
