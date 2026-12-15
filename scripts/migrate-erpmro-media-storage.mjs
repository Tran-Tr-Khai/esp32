import { createHash } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import { copyFile, lstat, mkdir, readdir, rmdir, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    erpmroDataDirectory,
    machineImageDirectory,
    partImageDirectory,
    repairImageDirectory,
    workOrderImageDirectory
} from '../config/erpmro-storage.config.js';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const legacyRoot = path.join(projectRoot, 'var', 'erpmro');
const apply = process.argv.includes('--apply');
const directories = [
    ['machine-images', machineImageDirectory],
    ['part-images', partImageDirectory],
    ['repair-images', repairImageDirectory],
    ['work-order-images', workOrderImageDirectory]
];

function assertWithin(parent, child, description) {
    const relative = path.relative(path.resolve(parent), path.resolve(child));
    if (!relative || relative.startsWith('..' + path.sep) || path.isAbsolute(relative))
        throw new Error(`${description} is outside its expected root.`);
}

async function listFiles(directory, base = directory) {
    let entries;
    try {
        entries = await readdir(directory, { withFileTypes: true });
    } catch (error) {
        if (error.code === 'ENOENT') return [];
        throw error;
    }

    const files = [];
    for (const entry of entries) {
        const filename = path.join(directory, entry.name);
        if (entry.isSymbolicLink()) throw new Error(`Symbolic links are not allowed: ${filename}`);
        if (entry.isDirectory()) files.push(...(await listFiles(filename, base)));
        else if (entry.isFile())
            files.push({ source: filename, relative: path.relative(base, filename) });
        else throw new Error(`Unsupported filesystem entry: ${filename}`);
    }
    return files;
}

async function sha256(filename) {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(filename)) hash.update(chunk);
    return hash.digest('hex');
}

async function verifySameFile(source, destination) {
    const [sourceStat, destinationStat] = await Promise.all([stat(source), stat(destination)]);
    return (
        sourceStat.isFile() &&
        destinationStat.isFile() &&
        sourceStat.size === destinationStat.size &&
        (await sha256(source)) === (await sha256(destination))
    );
}

async function removeEmptyDirectories(directory) {
    let entries;
    try {
        entries = await readdir(directory, { withFileTypes: true });
    } catch (error) {
        if (error.code === 'ENOENT') return;
        throw error;
    }
    for (const entry of entries) {
        if (entry.isDirectory()) await removeEmptyDirectories(path.join(directory, entry.name));
    }
    await rmdir(directory).catch((error) => {
        if (!['ENOENT', 'ENOTEMPTY'].includes(error.code)) throw error;
    });
}

const plan = [];
const destinationPaths = new Set();
for (const [legacyName, destinationDirectory] of directories) {
    const sourceDirectory = path.join(legacyRoot, legacyName);
    assertWithin(legacyRoot, sourceDirectory, 'Legacy image directory');
    assertWithin(erpmroDataDirectory, destinationDirectory, 'New image directory');
    const sourceFiles = await listFiles(sourceDirectory);
    for (const file of sourceFiles) {
        const destination = path.resolve(destinationDirectory, file.relative);
        assertWithin(destinationDirectory, destination, 'Destination file');
        if (destinationPaths.has(destination))
            throw new Error(`Two legacy files map to the same destination: ${file.relative}`);
        destinationPaths.add(destination);

        let exists = false;
        try {
            const targetStat = await lstat(destination);
            if (!targetStat.isFile() || targetStat.isSymbolicLink())
                throw new Error(`Destination is not a regular file: ${destination}`);
            exists = true;
            if (!(await verifySameFile(file.source, destination)))
                throw new Error(`Destination already contains different data: ${destination}`);
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
        }
        plan.push({ ...file, destination, exists });
    }
}

const totalBytes = (await Promise.all(plan.map((file) => stat(file.source)))).reduce(
    (total, file) => total + file.size,
    0
);
console.log(
    JSON.stringify(
        {
            dryRun: !apply,
            dataDirectory: erpmroDataDirectory,
            files: plan.length,
            alreadyVerified: plan.filter((file) => file.exists).length,
            bytes: totalBytes
        },
        null,
        2
    )
);

if (!apply) {
    console.log(
        'No files changed. Pass --apply to copy, verify, and remove the legacy image files.'
    );
    process.exit(0);
}

for (const file of plan) {
    if (file.exists) continue;
    await mkdir(path.dirname(file.destination), { recursive: true });
    await copyFile(file.source, file.destination, constants.COPYFILE_EXCL);
}

for (const file of plan) {
    if (!(await verifySameFile(file.source, file.destination)))
        throw new Error(`Post-copy verification failed: ${file.relative}`);
}

for (const file of plan) await unlink(file.source);
for (const [legacyName] of directories)
    await removeEmptyDirectories(path.join(legacyRoot, legacyName));

console.log(
    'All image files were verified in the shared data directory; legacy image folders are empty.'
);
