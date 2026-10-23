import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';
import test from 'node:test';
import { buildNotesExtensionArchive } from './notes-extension-archive.js';

test('Task Notes extension download is a readable ZIP with only public helper files', async () => {
    const archive = await buildNotesExtensionArchive();
    const files = new Map();
    let offset = 0;

    while (archive.readUInt32LE(offset) === 0x04034b50) {
        const compressedSize = archive.readUInt32LE(offset + 18);
        const nameLength = archive.readUInt16LE(offset + 26);
        const extraLength = archive.readUInt16LE(offset + 28);
        const nameStart = offset + 30;
        const dataStart = nameStart + nameLength + extraLength;
        const name = archive.toString('utf8', nameStart, dataStart - extraLength);
        const data = archive.subarray(dataStart, dataStart + compressedSize);
        files.set(name, inflateRawSync(data).toString('utf8'));
        offset = dataStart + compressedSize;
    }

    assert.deepEqual(
        [...files.keys()],
        [
            'task-notes-chatgpt-capture/manifest.json',
            'task-notes-chatgpt-capture/content.js',
            'task-notes-chatgpt-capture/README.md'
        ]
    );
    assert.match(files.get('task-notes-chatgpt-capture/manifest.json'), /"manifest_version": 3/);
    assert.match(
        files.get('task-notes-chatgpt-capture/content.js'),
        /addEventListener\(\s*['"]copy['"]/
    );
    assert.doesNotMatch([...files.keys()].join('\n'), /\.env|token|secret/i);
});
