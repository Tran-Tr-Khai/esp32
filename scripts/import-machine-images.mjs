import JSZip from 'jszip';
import { XMLParser } from 'fast-xml-parser';
import { ERPMRO_GOOGLE_SHEETS } from '../config/erpmro-google-sheets.config.js';
import { googleSheetExportUrl } from '../services/erpmro/google-sheet-source.js';
import { getMaintenanceData } from '../services/erpmro/data-source.js';
import { setMachineImage } from '../services/erpmro/machine-store.js';
import { saveMachineImage } from '../services/erpmro/machine-image.js';
import { loadAssetSource, previewAssetImport } from '../services/erpmro/asset-source.js';

const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_'
});
const source = await loadAssetSource();
const validRows = new Map(
    previewAssetImport(source.rows)
        .rows.filter((row) => !row.issue)
        .map((row) => [`${row.workshop}:${row.code}`, row])
);
const data = await getMaintenanceData();
const base = await getMaintenanceData({ includeCreated: false });
const report = { imported: [], existing: [], skipped: [], sourceImages: {} };

for (const { workshop, gid } of ERPMRO_GOOGLE_SHEETS.machines) {
    const url = googleSheetExportUrl(gid, 'xlsx');
    const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error(`Không xuất được XLSX của ${workshop}: ${response.status}`);
    const zip = await JSZip.loadAsync(Buffer.from(await response.arrayBuffer()));
    const xml = async (path) => parser.parse(await zip.file(path).async('string'));
    const drawingFile = Object.keys(zip.files).find((path) =>
        /^xl\/drawings\/drawing\d+\.xml$/.test(path)
    );
    if (!drawingFile) {
        report.sourceImages[workshop] = 0;
        continue;
    }
    const drawingRelsFile = drawingFile.replace('xl/drawings/', 'xl/drawings/_rels/') + '.rels';
    const relationships = (await xml(drawingRelsFile)).Relationships;
    const imageByRel = new Map(
        [].concat(relationships.Relationship).map((item) => [item['@_Id'], item['@_Target']])
    );
    const drawing = (await xml(drawingFile))['xdr:wsDr'];
    const anchors = [].concat(
        drawing['xdr:twoCellAnchor'] || [],
        drawing['xdr:oneCellAnchor'] || []
    );
    report.sourceImages[workshop] = anchors.length;
    const strings = [].concat((await xml('xl/sharedStrings.xml')).sst.si).map((entry) =>
        typeof entry.t === 'string'
            ? entry.t
            : []
                  .concat(entry.r || [])
                  .map((part) => part.t || '')
                  .join('')
    );
    const sheet = (await xml('xl/worksheets/sheet1.xml')).worksheet;
    const codesByRow = new Map(
        [].concat(sheet.sheetData.row).map((row) => {
            const cell = []
                .concat(row.c || [])
                .find(
                    (item) =>
                        item['@_r'] ===
                        `${ERPMRO_GOOGLE_SHEETS.machineImageCodeColumn}${row['@_r']}`
                );
            return [Number(row['@_r']), cell?.['@_t'] === 's' ? strings[Number(cell.v)] : cell?.v];
        })
    );
    for (const anchor of anchors) {
        const rowNumber = Number(anchor['xdr:from']?.['xdr:row']) + 1;
        const code = String(codesByRow.get(rowNumber) || '')
            .trim()
            .toUpperCase();
        const imageRel =
            anchor['xdr:pic']?.['xdr:blipFill']?.['a:blip']?.['@_r:embed'] ||
            anchor['xdr:pic']?.['a:blip']?.['@_r:embed'];
        const target = imageByRel.get(imageRel);
        const mediaPath = target?.replace(/^\.\.\/media\//, 'xl/media/');
        const machine = data.assets_machines.find((item) => item.code === code);
        if (
            !validRows.has(`${workshop}:${code}`) ||
            !machine ||
            !mediaPath ||
            !zip.file(mediaPath)
        ) {
            report.skipped.push({
                workshop,
                row: rowNumber,
                code,
                reason: 'Mã dải, khác workshop hoặc ảnh không khớp'
            });
            continue;
        }
        if (machine.image_filename) {
            report.existing.push(code);
            continue;
        }
        const filename = await saveMachineImage(
            await zip.file(mediaPath).async('nodebuffer'),
            machine.id
        );
        await setMachineImage(machine.id, filename, base);
        machine.image_filename = filename;
        report.imported.push({ workshop, code, row: rowNumber });
    }
}
console.log(JSON.stringify(report, null, 2));
