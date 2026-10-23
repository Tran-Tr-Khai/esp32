import { readFile } from 'node:fs/promises';
import { deflateRawSync } from 'node:zlib';

const extensionRoot = new URL('../browser/chatgpt-dom-capture/', import.meta.url);
const extensionFiles = [
    ['manifest.json', 'task-notes-chatgpt-capture/manifest.json'],
    ['content.js', 'task-notes-chatgpt-capture/content.js'],
    ['README.md', 'task-notes-chatgpt-capture/README.md']
];

const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
        value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    return value >>> 0;
});

function crc32(data) {
    let value = 0xffffffff;
    for (const byte of data) value = crcTable[(value ^ byte) & 0xff] ^ (value >>> 8);
    return ~value >>> 0;
}

function makeZip(entries) {
    const localRecords = [];
    const centralRecords = [];
    let offset = 0;

    for (const entry of entries) {
        const name = Buffer.from(entry.name);
        const compressed = deflateRawSync(entry.data);
        const checksum = crc32(entry.data);
        const local = Buffer.alloc(30 + name.length);

        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(20, 4);
        local.writeUInt16LE(0, 6);
        local.writeUInt16LE(8, 8);
        local.writeUInt32LE(0, 10);
        local.writeUInt32LE(checksum, 14);
        local.writeUInt32LE(compressed.length, 18);
        local.writeUInt32LE(entry.data.length, 22);
        local.writeUInt16LE(name.length, 26);
        name.copy(local, 30);
        localRecords.push(local, compressed);

        const central = Buffer.alloc(46 + name.length);
        central.writeUInt32LE(0x02014b50, 0);
        central.writeUInt16LE(20, 4);
        central.writeUInt16LE(20, 6);
        central.writeUInt16LE(0, 8);
        central.writeUInt16LE(8, 10);
        central.writeUInt32LE(0, 12);
        central.writeUInt32LE(checksum, 16);
        central.writeUInt32LE(compressed.length, 20);
        central.writeUInt32LE(entry.data.length, 24);
        central.writeUInt16LE(name.length, 28);
        central.writeUInt32LE(offset, 42);
        name.copy(central, 46);
        centralRecords.push(central);

        offset += local.length + compressed.length;
    }

    const centralDirectory = Buffer.concat(centralRecords);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(centralDirectory.length, 12);
    end.writeUInt32LE(offset, 16);

    return Buffer.concat([...localRecords, centralDirectory, end]);
}

export async function buildNotesExtensionArchive() {
    const entries = await Promise.all(
        extensionFiles.map(async ([source, name]) => ({
            name,
            data: await readFile(new URL(source, extensionRoot))
        }))
    );

    return makeZip(entries);
}
