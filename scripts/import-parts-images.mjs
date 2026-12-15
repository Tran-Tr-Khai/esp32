import { mkdir, writeFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { XMLParser } from 'fast-xml-parser';
import sharp from 'sharp';
import { ERPMRO_GOOGLE_SHEETS } from '../config/erpmro-google-sheets.config.js';
import { partImageDirectoryUrl as outputDir } from '../config/erpmro-storage.config.js';
import { googleSheetExportUrl } from '../services/erpmro/google-sheet-source.js';
import { preparePartImage } from '../services/erpmro/part-image.js';

const tabs = ERPMRO_GOOGLE_SHEETS.parts;
const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_'
});
const snapshotUrl = new URL('../docs/mro/imported-parts-catalog.json', import.meta.url);
const { readFile } = await import('node:fs/promises');
const snapshot = JSON.parse(await readFile(snapshotUrl, 'utf8'));
const itemBySource = new Map(
    snapshot.items.map((item) => [`${item.source_scope || item.scope}:${item.source_row}`, item])
);
await mkdir(outputDir, { recursive: true });
const report = {};
for (const tab of tabs) {
    const { scope, gid } = tab;
    const response = await fetch(googleSheetExportUrl(gid, 'xlsx'), {
        signal: AbortSignal.timeout(120000)
    });
    if (!response.ok) throw new Error(`${scope}: HTTP ${response.status}`);
    const zip = await JSZip.loadAsync(Buffer.from(await response.arrayBuffer()));
    const drawingPath = Object.keys(zip.files).find((path) =>
        /^xl\/drawings\/drawing\d+\.xml$/.test(path)
    );
    if (!drawingPath) {
        report[scope] = 0;
        continue;
    }
    const parse = async (path) => parser.parse(await zip.file(path).async('string'));
    const relsPath = drawingPath.replace('xl/drawings/', 'xl/drawings/_rels/') + '.rels';
    const rels = new Map(
        []
            .concat((await parse(relsPath)).Relationships.Relationship || [])
            .map((rel) => [rel['@_Id'], rel['@_Target']])
    );
    const drawing = (await parse(drawingPath))['xdr:wsDr'];
    const anchors = [].concat(
        drawing['xdr:twoCellAnchor'] || [],
        drawing['xdr:oneCellAnchor'] || []
    );
    let saved = 0;
    for (const anchor of anchors) {
        const row = Number(anchor['xdr:from']?.['xdr:row']) + 1;
        const col = Number(anchor['xdr:from']?.['xdr:col']);
        const item = itemBySource.get(`${scope}:${row}`);
        if (!item || col !== tab.imageColumn) continue;
        const rel = anchor['xdr:pic']?.['xdr:blipFill']?.['a:blip']?.['@_r:embed'];
        const target = rels.get(rel);
        const mediaPath = target?.replace(/^\.\.\/media\//, 'xl/media/');
        const media = zip.file(mediaPath || '');
        if (!media) continue;
        const filename = `${scope}-${row}-${(item.image_count || 0) + 1}.webp`;
        try {
            const optimized = await sharp(await media.async('nodebuffer'))
                .rotate()
                .resize({
                    width: 960,
                    height: 960,
                    fit: 'inside',
                    withoutEnlargement: true
                })
                .webp({ quality: 78 })
                .toBuffer();
            await writeFile(new URL(filename, outputDir), optimized);
            await preparePartImage(filename);
            item.image_count = (item.image_count || 0) + 1;
            item.image_filename ||= filename;
            saved += 1;
        } catch (error) {
            console.warn(`${scope}:${row}: ${error.message}`);
        }
    }
    report[scope] = saved;
}
await writeFile(snapshotUrl, `${JSON.stringify(snapshot, null, 2)}\n`);
console.log(
    JSON.stringify(
        {
            images: report,
            itemsWithImage: snapshot.items.filter((item) => item.image_filename).length
        },
        null,
        2
    )
);
