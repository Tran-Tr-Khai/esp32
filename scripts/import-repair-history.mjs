import JSZip from 'jszip';
import { XMLParser } from 'fast-xml-parser';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { ERPMRO_GOOGLE_SHEETS } from '../config/erpmro-google-sheets.config.js';
import { repairImageDirectoryUrl as imageDir } from '../config/erpmro-storage.config.js';
import {
    cleanGoogleSheetCell as normalize,
    fetchGoogleSheetCsvTab,
    parseCsv
} from '../services/erpmro/google-sheet-source.js';
import { getMaintenanceData } from '../services/erpmro/data-source.js';
import { importRepairHistoryMachines } from '../services/erpmro/machine-store.js';
import { readCreatedRepairs } from '../services/erpmro/repair-store.js';
import { imageExtension } from '../services/erpmro/machine-image.js';
import { prepareRepairImage } from '../services/erpmro/repair-image.js';

const { gid } = ERPMRO_GOOGLE_SHEETS.repairHistory;
const key = (no, incident) => `${normalize(no)}|${normalize(incident).toLocaleLowerCase('vi')}`;
const validDate = (value) => {
    const match = normalize(value).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!match) return null;
    const date = `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
    return !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date
        ? date
        : null;
};
const localTime = (date, value) => {
    const match = normalize(value).match(/^(\d{1,2}):(\d{2})$/);
    if (!date || !match || Number(match[1]) > 23 || Number(match[2]) > 59) return null;
    return `${date}T${match[1].padStart(2, '0')}:${match[2]}`;
};
const duration = (value) => {
    const text = normalize(value).toLocaleLowerCase('vi');
    const hours = text.match(/(\d+(?:[.,]\d+)?)\s*(?:h|giờ)/);
    const minutes = text.match(/(\d+)\s*(?:p|phút)/);
    return hours || minutes
        ? Math.round(Number((hours?.[1] || '0').replace(',', '.')) * 60) + Number(minutes?.[1] || 0)
        : null;
};

const zip = await JSZip.loadAsync(await readFile('var/erpmro/source.xlsx'));
const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_'
});
const xml = async (path) => parser.parse(await zip.file(path).async('string'));
const strings = [].concat((await xml('xl/sharedStrings.xml')).sst.si).map((entry) =>
    typeof entry.t === 'string'
        ? entry.t
        : []
              .concat(entry.r || [])
              .map((part) => part.t || '')
              .join('')
);
const oldRows = new Map();
for (const row of [].concat((await xml('xl/worksheets/sheet3.xml')).worksheet.sheetData.row)) {
    const cells = [].concat(row.c || []);
    const value = (column) => {
        const cell = cells.find((item) => item['@_r'] === `${column}${row['@_r']}`);
        return cell?.['@_t'] === 's' ? strings[Number(cell.v)] : cell?.v;
    };
    if (value('J')) oldRows.set(Number(row['@_r']), { no: value('C'), incident: value('J') });
}
const drawing = (await xml('xl/drawings/drawing3.xml'))['xdr:wsDr'];
const relationships = (await xml('xl/drawings/_rels/drawing3.xml.rels')).Relationships;
const imageByRel = new Map(
    [].concat(relationships.Relationship).map((item) => [item['@_Id'], item['@_Target']])
);
const imagesByKey = new Map();
for (const anchor of [].concat(
    drawing['xdr:twoCellAnchor'] || [],
    drawing['xdr:oneCellAnchor'] || []
)) {
    const oldRow = Number(anchor['xdr:from']?.['xdr:row']) + 1;
    const oldRecord = oldRows.get(oldRow);
    const rel = anchor['xdr:pic']?.['xdr:blipFill']?.['a:blip']?.['@_r:embed'];
    const mediaPath = imageByRel.get(rel)?.replace('../media/', 'xl/media/');
    if (!oldRecord || !zip.file(mediaPath)) continue;
    const lookup = key(oldRecord.no, oldRecord.incident);
    const imageList = imagesByKey.get(lookup) || [];
    imageList.push({
        column: Number(anchor['xdr:from']?.['xdr:col']),
        mediaPath
    });
    imagesByKey.set(lookup, imageList);
}

const { csv } = await fetchGoogleSheetCsvTab(ERPMRO_GOOGLE_SHEETS.repairHistory, {
    timeoutMs: 30000,
    maxBytes: Number.MAX_SAFE_INTEGER
});
const rows = parseCsv(csv)
    .slice(6)
    .map((cells, index) => ({ sourceRow: index + 7, cells }))
    .filter(({ cells }) => normalize(cells[9]));
const baseData = await getMaintenanceData({ includeCreated: false });
await importRepairHistoryMachines(
    rows.map(({ sourceRow, cells }) => ({
        source_reference: `${gid}:${sourceRow}`,
        machine_code: normalize(cells[5]),
        machine_name: normalize(cells[4]),
        workshop: normalize(cells[3])
    })),
    baseData
);
const data = await getMaintenanceData();
const machines = new Map(
    data.assets_machines.map((machine) => [machine.code.toUpperCase(), machine])
);
const existing = await readCreatedRepairs();
const existingByRef = new Map(
    existing
        .filter((item) => item.source === 'sheet_import')
        .map((item) => [item.source_reference, item])
);
const priorReview = JSON.parse(
    await readFile(
        new URL('../var/erpmro/repair-import-review.json', import.meta.url),
        'utf8'
    ).catch(() => '{"records":[]}')
);
const priorReviewByRef = new Map(priorReview.records.map((item) => [item.source_reference, item]));
let nextId = Math.max(0, ...data.maintenance_repair_records.map((item) => Number(item.id)));
await mkdir(imageDir, { recursive: true });
const review = [];
let imported = 0;
let updated = 0;
let linkedImages = 0;
for (const { sourceRow, cells } of rows) {
    const sourceRef = `${gid}:${sourceRow}`;
    const code = normalize(cells[5]).toUpperCase();
    const incident = normalize(cells[9]);
    const date = validDate(cells[8]);
    const machine = machines.get(code);
    const candidates = imagesByKey.get(key(cells[2], incident)) || [];
    const photoFiles = [];
    for (const [index, candidate] of candidates.entries()) {
        const buffer = await zip.file(candidate.mediaPath).async('nodebuffer');
        const extension = imageExtension(buffer);
        if (!extension) continue;
        const hash = createHash('sha256').update(buffer).digest('hex').slice(0, 12);
        const filename = `history-${sourceRow}-${index}-${hash}.${extension}`;
        await writeFile(new URL(filename, imageDir), buffer);
        await prepareRepairImage(filename);
        photoFiles.push({ filename, source_column: candidate.column });
    }
    const priorSource = priorReviewByRef.get(sourceRef);
    const currentPhotos =
        priorSource?.photo_source === 'sheet_html' &&
        priorSource.source_no === normalize(cells[2]) &&
        priorSource.machine_code === (code || null) &&
        priorSource.incident_type === incident
            ? priorSource.photo_files
            : null;
    const mergedPhotos = currentPhotos || photoFiles;
    const issues = [];
    if (!machine) issues.push(code ? 'Mã máy chưa có trong danh mục' : 'Thiếu mã máy');
    if (!date) issues.push('Ngày không hợp lệ hoặc là khoảng ngày');
    const staged = {
        source_reference: sourceRef,
        source_no: normalize(cells[2]),
        source_row: sourceRow,
        machine_code: code || null,
        machine_name: normalize(cells[4]),
        workshop: normalize(cells[3]),
        incident_date_raw: normalize(cells[8]),
        incident_type: incident,
        symptom: normalize(cells[11]),
        photo_files: mergedPhotos,
        photo_source: currentPhotos ? 'sheet_html' : 'xlsx',
        issues,
        cells
    };
    review.push(staged);
    if (issues.length) continue;
    const breakdownAt = localTime(date, cells[12]);
    const finishedAtRaw = localTime(date, cells[13]);
    const finishedAt =
        finishedAtRaw && (!breakdownAt || finishedAtRaw >= breakdownAt) ? finishedAtRaw : null;
    const partName = normalize(cells[17]);
    const partCode = normalize(cells[18]);
    const repairStatus =
        finishedAt || normalize(cells[24]).toUpperCase() === 'OK' ? 'completed' : 'in_progress';
    const prior = existingByRef.get(sourceRef);
    const id = prior?.id || ++nextId;
    const record = {
        id,
        machine_id: machine.id,
        incident_date: date,
        incident_type: incident,
        position: normalize(cells[10]),
        symptom: normalize(cells[11]) || incident,
        breakdown_at: breakdownAt,
        finished_at: finishedAt,
        downtime_minutes:
            duration(cells[14]) ??
            (breakdownAt && finishedAt
                ? Math.round((Date.parse(finishedAt) - Date.parse(breakdownAt)) / 60000)
                : null),
        root_cause: normalize(cells[15]),
        repair_steps: normalize(cells[19]),
        technician: normalize(cells[21]),
        recommendation: normalize(cells[22]),
        repair_status: repairStatus,
        parts:
            partName || partCode
                ? [
                      {
                          item_id: null,
                          part_name: partName,
                          part_code: partCode,
                          quantity: null,
                          replaced_detail: normalize(cells[20])
                      }
                  ]
                : [],
        replaced_parts_text: normalize(cells[20]),
        photo_files: mergedPhotos,
        photo_source: currentPhotos ? 'sheet_html' : 'xlsx',
        photo_url: mergedPhotos.length ? `/maintenance/repairs/${id}/photos` : null,
        video_url: /^https?:\/\//i.test(normalize(cells[23])) ? normalize(cells[23]) : null,
        source: 'sheet_import',
        source_reference: sourceRef,
        source_no: normalize(cells[2]),
        source_workshop: normalize(cells[3]),
        source_machine_code: code,
        created_at: prior?.created_at || new Date().toISOString()
    };
    if (prior) {
        existing[existing.findIndex((item) => item.source_reference === sourceRef)] = record;
        updated += 1;
    } else {
        existing.push(record);
        imported += 1;
    }
    linkedImages += mergedPhotos.length;
}
await writeFile(
    new URL('../var/erpmro/repairs.json', import.meta.url),
    `${JSON.stringify({ records: existing }, null, 2)}\n`
);
await writeFile(
    new URL('../var/erpmro/repair-import-review.json', import.meta.url),
    `${JSON.stringify({ source_gid: gid, total: rows.length, records: review }, null, 2)}\n`
);
console.log(
    JSON.stringify(
        {
            sourceRows: rows.length,
            imported,
            updated,
            linked: existing.filter((item) => item.source === 'sheet_import').length,
            review: review.filter((item) => item.issues.length).length,
            sourceImageRecords: review.filter((item) => item.photo_files.length).length,
            linkedImages
        },
        null,
        2
    )
);
