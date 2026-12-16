import { createHash } from 'node:crypto';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { repairImageDirectoryUrl as imageDir } from '../../config/erpmro-storage.config.js';
import { readCreatedRepairs } from './repair-store.js';
import { importRepairHistoryMachines } from './machine-store.js';
import { createDomainError } from './domain-error.js';
import { ERPMRO_GOOGLE_SHEETS } from '../../config/erpmro-google-sheets.config.js';
import {
    cleanGoogleSheetCell as clean,
    fetchGoogleSheetCsvTab,
    fingerprintGoogleSheetCsv,
    googleSheetEditUrl,
    parseCsv
} from './google-sheet-source.js';
import { supportedImageExtension } from './image-validation.js';
import { prepareRepairImage } from './repair-image.js';
import { getAssetCatalog } from '../../models/erpmro/asset.model.js';
import { getRepairImportRows, saveRepairImportState } from '../../models/erpmro/repair.model.js';

const sourceGid = ERPMRO_GOOGLE_SHEETS.repairHistory.gid;
const normalize = (value) => clean(value).replace(/\s+/g, '').toLocaleLowerCase('vi');
const splitCellLines = (value) =>
    String(value ?? '')
        .split(/\r?\n/)
        .map(clean)
        .filter(Boolean);
const extractMachineCodes = (value) =>
    String(value ?? '')
        .toUpperCase()
        .match(/[A-Z0-9]+(?:-[A-Z0-9]+)+/g) || [];
const plainHtml = (value) =>
    clean(
        value
            .replace(/<[^>]*>/g, '')
            .replaceAll('&nbsp;', ' ')
            .replaceAll('&gt;', '>')
            .replaceAll('&lt;', '<')
            .replaceAll('&amp;', '&')
            .replaceAll('&quot;', '"')
            .replaceAll('&#39;', "'")
            .replaceAll('&#x27;', "'")
    );

export async function loadRepairGoogleSheet(fetcher = fetch) {
    const { csv } = await fetchGoogleSheetCsvTab(ERPMRO_GOOGLE_SHEETS.repairHistory, {
        fetcher,
        timeoutMs: 60000,
        maxBytes: 4_000_000,
        httpErrorMessage: (_tab, status) => `Không tải được Google Sheet (${status}).`,
        tooLargeMessage: 'Tab lịch sử vượt giới hạn đọc 4 MB.'
    });
    const parsed = parseCsv(csv);
    const headers = parsed[5] || [];
    const findColumn = (...patterns) =>
        headers.findIndex((header) => patterns.some((pattern) => pattern.test(clean(header))));
    const columns = {
        event: findColumn(/^sự kiện\b/i, /^event\b/i),
        workshop: findColumn(/workshop/i, /xưởng/i),
        machineName: findColumn(/machine\s*name/i, /tên máy/i),
        machineCode: findColumn(/asset\s*code/i, /mã\s*(?:thiết bị|máy)/i),
        date: findColumn(/^ngày\b/i, /^date\b/i),
        incident: findColumn(/maintenance\s*\/\s*incident/i, /bảo trì\s*\/\s*sự cố/i),
        position: findColumn(/^vị trí\b/i, /^position\b/i),
        symptom: findColumn(/detailed description/i, /mô tả sự cố/i),
        breakdown: findColumn(/break\s*time/i, /thời gian hư hỏng/i),
        finished: findColumn(/finish\s*time/i, /thời gian hoàn thành/i),
        duration: findColumn(/total break time/i, /tổng thời gian dừng/i),
        cause: findColumn(/^causes\b/i, /^nguyên nhân\b/i),
        partName: findColumn(/^part name\b/i, /^tên phụ tùng\b/i),
        partCode: findColumn(/^part code\b/i, /^mã phụ tùng\b/i),
        steps: findColumn(/repair steps/i, /các bước.*sửa chữa/i),
        replaced: findColumn(/replaced parts/i, /linh kiện.*thay thế/i),
        technician: findColumn(/person repair/i, /người sửa chữa/i),
        recommendation: findColumn(/propose/i, /đề xuất/i),
        video: findColumn(/^video$/i),
        status: findColumn(/^status$/i, /^tình trạng/i)
    };
    if (columns.event < 0 || columns.machineCode < 0 || columns.incident < 0)
        throw createDomainError(
            'Tab lịch sử cần có các cột Sự kiện, Asset code và Maintenance/Incident.'
        );
    const rows = parsed
        .slice(6)
        .map((cells, index) => {
            const sourceRow = index + 7;
            const machineCode = clean(cells[columns.machineCode]).toUpperCase();
            return {
                sourceRow,
                sheetRow: sourceRow,
                sourceNo: clean(cells[columns.event]),
                workshop: clean(cells[columns.workshop]),
                machineName: clean(cells[columns.machineName]),
                sourceMachineCode: machineCode,
                machineNameLines: splitCellLines(cells[columns.machineName]),
                machineCodeLines: splitCellLines(cells[columns.machineCode]).map((code) =>
                    code.toUpperCase()
                ),
                machineCode,
                incidentDateRaw: clean(cells[columns.date]),
                date: parseSourceDate(cells[columns.date]),
                incident: clean(cells[columns.incident]),
                position: clean(cells[columns.position]),
                symptom: clean(cells[columns.symptom]),
                breakdown: clean(cells[columns.breakdown]),
                finished: clean(cells[columns.finished]),
                duration: clean(cells[columns.duration]),
                cause: clean(cells[columns.cause]),
                partName: clean(cells[columns.partName]),
                partCode: clean(cells[columns.partCode]),
                steps: clean(cells[columns.steps]),
                replaced: clean(cells[columns.replaced]),
                technician: clean(cells[columns.technician]),
                recommendation: clean(cells[columns.recommendation]),
                video: clean(cells[columns.video]),
                status: clean(cells[columns.status])
            };
        })
        .filter((row) => row.incident);
    if (!rows.length) throw createDomainError('Không tìm thấy dòng sự cố trong Google Sheet.');
    return { rows, fingerprint: fingerprintGoogleSheetCsv(csv) };
}

async function loadGoogleSheetPhotos(rows, fetcher = fetch) {
    const url = googleSheetEditUrl(sourceGid);
    const response = await fetcher(url, { signal: AbortSignal.timeout(60000) });
    if (!response.ok)
        throw createDomainError(`Không đọc được ảnh Google Sheet (${response.status}).`, 502);
    const html = await response.text();
    if (html.length > 12_000_000)
        throw createDomainError('Trang Google Sheet vượt giới hạn đọc ảnh.', 413);
    const sourceBySheetRow = new Map(rows.map((row) => [row.sheetRow, row]));
    const photosBySheetRow = new Map();
    const htmlRows = [...html.matchAll(/<tr\b[^>]*>.*?<\/tr>/gs)]
        .map(([markup]) => {
            const match = markup.match(new RegExp(`id="${sourceGid}R(\\d+)"`));
            if (!match) return null;
            const cells = [...markup.matchAll(/<td\b[^>]*>(.*?)<\/td>/gs)].map(
                ([, value]) => value
            );
            const photos = cells.flatMap((value, index) =>
                [...value.matchAll(/<img\b[^>]*src="([^"]+)"/g)].map(([, src]) => ({
                    column: index + 1,
                    url: src.replaceAll('&amp;', '&')
                }))
            );
            return { sheetRow: Number(match[1]) + 1, cells, photos };
        })
        .filter(Boolean);
    if (!htmlRows.length)
        throw createDomainError('Google Sheet không trả về các dòng để đối chiếu ảnh.', 502);
    for (const htmlRow of htmlRows) {
        if (!htmlRow.photos.length) continue;
        const row = sourceBySheetRow.get(htmlRow.sheetRow);
        if (!row) continue;
        if (
            normalize(plainHtml(htmlRow.cells[2] || '')) !== normalize(row.sourceNo) ||
            normalize(plainHtml(htmlRow.cells[5] || '')) !==
                normalize(row.sourceMachineCode || row.machineCode) ||
            normalize(plainHtml(htmlRow.cells[9] || '')) !== normalize(row.incident)
        ) {
            throw createDomainError(
                `Dữ liệu dòng ${htmlRow.sheetRow} thay đổi trong lúc đồng bộ ảnh. Hãy tải lại xem trước.`,
                409
            );
        }
        photosBySheetRow.set(htmlRow.sheetRow, htmlRow.photos);
    }
    const visibleRows = htmlRows.length ? Math.max(...htmlRows.map((row) => row.sheetRow)) : 0;
    return { photosBySheetRow, visibleRows, scannedRows: htmlRows.length };
}

async function saveGoogleSheetPhotos(photos, targetRow, existingPhotos, existingFiles) {
    const files = [...(existingPhotos || [])];
    let added = 0;
    for (const [index, photo] of photos.entries()) {
        const imageUrl = new URL(photo.url);
        if (
            imageUrl.protocol !== 'https:' ||
            (imageUrl.hostname !== 'docs.google.com' &&
                !imageUrl.hostname.endsWith('.googleusercontent.com'))
        )
            throw createDomainError('Google Sheet chứa ảnh từ nguồn không được phép đồng bộ.');
        const sourceFingerprint = createHash('sha256').update(photo.url).digest('hex').slice(0, 16);
        const photoIndex = files.findIndex((item) => Number(item.source_column) === photo.column);
        if (
            photoIndex >= 0 &&
            existingFiles.has(files[photoIndex].filename) &&
            (!files[photoIndex].source_fingerprint ||
                files[photoIndex].source_fingerprint === sourceFingerprint)
        )
            continue;
        let response;
        for (let attempt = 0; attempt < 5; attempt += 1) {
            response = await fetch(imageUrl, { signal: AbortSignal.timeout(30000) });
            if (response.status !== 429 && response.status !== 503) break;
            await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
        }
        if (!response.ok)
            throw createDomainError(
                `Không tải được ảnh ở dòng ${targetRow} (${response.status}).`,
                502
            );
        const contentLength = Number(response.headers.get('content-length'));
        if (contentLength > 25 * 1024 * 1024)
            throw createDomainError(`Ảnh ở dòng ${targetRow} vượt giới hạn 25 MB.`, 413);
        const bytes = Buffer.from(await response.arrayBuffer());
        if (bytes.length > 25 * 1024 * 1024)
            throw createDomainError(`Ảnh ở dòng ${targetRow} vượt giới hạn 25 MB.`, 413);
        const extension = supportedImageExtension(bytes);
        if (!extension)
            throw createDomainError(`Định dạng ảnh ở dòng ${targetRow} không được hỗ trợ.`);
        const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
        const previousFile = files[photoIndex]?.filename;
        const filename =
            previousFile?.endsWith(`-${hash}.${extension}`) && existingFiles.has(previousFile)
                ? previousFile
                : `history-${targetRow}-${index}-${hash}.${extension}`;
        if (!existingFiles.has(filename)) {
            await writeFile(new URL(filename, imageDir), bytes);
            await prepareRepairImage(filename);
            existingFiles.add(filename);
        }
        const savedPhoto = {
            filename,
            source_column: photo.column,
            source_fingerprint: sourceFingerprint
        };
        if (photoIndex >= 0) files[photoIndex] = savedPhoto;
        else files.push(savedPhoto);
        added += 1;
    }
    return { files, added };
}

async function applyGoogleSheetPhotos(rows, reviewRecords) {
    const photoSource = await loadGoogleSheetPhotos(rows);
    const reviewByRef = new Map(reviewRecords.map((record) => [record.source_reference, record]));
    const photoUpdates = [];
    await mkdir(imageDir, { recursive: true });
    const existingFiles = new Set(await readdir(imageDir).catch(() => []));
    let added = 0;
    let rowsWithNewPhotos = 0;
    async function processRow(row) {
        const reviewRecord = reviewByRef.get(row.sourceRef);
        if (!reviewRecord) return;
        const storedPhotos = reviewRecord.photo_files || [];
        const existingPhotos =
            reviewRecord.photo_source === 'xlsx'
                ? storedPhotos.map((photo) => ({
                      ...photo,
                      source_column: Number(photo.source_column) + 1
                  }))
                : storedPhotos;
        const result = await saveGoogleSheetPhotos(
            photoSource.photosBySheetRow.get(row.sheetRow) || [],
            row.sourceRow,
            existingPhotos,
            existingFiles
        );
        if (!result.added) return;
        reviewRecord.photo_files = result.files;
        reviewRecord.photo_source = 'sheet_html';
        photoUpdates.push(reviewRecord);
        rowsWithNewPhotos += 1;
        added += result.added;
    }
    // Limit simultaneous downloads and WebP conversions on the UI server.
    const pending = rows.filter((row) => photoSource.photosBySheetRow.get(row.sheetRow)?.length);
    for (let i = 0; i < pending.length; i += 3) {
        await Promise.all(pending.slice(i, i + 3).map(processRow));
    }
    const sourceRowsVisible = rows.filter((row) => row.sheetRow <= photoSource.visibleRows).length;
    return {
        photoUpdates,
        scannedRows: photoSource.scannedRows,
        visibleThroughSourceRow: photoSource.visibleRows,
        sourceRowsVisible,
        sourceRowsTotal: rows.length,
        rowsWithPhotos: rows.filter((row) => reviewByRef.get(row.sourceRef)?.photo_files?.length)
            .length,
        rowsWithNewPhotos,
        added,
        partial: sourceRowsVisible < rows.length
    };
}

function parseSourceDate(value) {
    const match = clean(value).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!match) return null;
    const first = Number(match[1]);
    const second = Number(match[2]);
    const day = first > 12 ? first : second > 12 ? second : first;
    const month = first > 12 ? second : second > 12 ? first : second;
    if (day < 1 || day > 31 || month < 1 || month > 12) return null;
    const iso = `${match[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const date = new Date(iso);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : null;
}

function canRegisterHistoryMachine(code, name, workshop, locationCodes) {
    const normalizedCode = clean(code).toUpperCase();
    const normalizedWorkshop = clean(workshop).toUpperCase();
    return Boolean(
        /^WS[1-4]-[A-Z0-9-]+$/.test(normalizedCode) &&
        normalizedCode.split('-')[0] === normalizedWorkshop &&
        clean(name) &&
        locationCodes.has(normalizedWorkshop)
    );
}

function localTime(date, value) {
    const match = clean(value).match(/^(\d{1,2}):(\d{2})$/);
    if (!date || !match || Number(match[1]) > 23 || Number(match[2]) > 59) return null;
    return date + 'T' + match[1].padStart(2, '0') + ':' + match[2];
}

function duration(value) {
    const text = clean(value).toLowerCase();
    const hours = text.match(/(\d+(?:[.,]\d+)?)\s*(?:h|giờ)/);
    const minutes = text.match(/(\d+)\s*(?:p|phút)/);
    return hours || minutes
        ? Math.round(Number((hours?.[1] || '0').replace(',', '.')) * 60) + Number(minutes?.[1] || 0)
        : null;
}

function repairSnapshot(row) {
    const breakdownAt = localTime(row.date, row.breakdown);
    const finishedAt = localTime(row.date, row.finished);
    const validFinishedAt =
        finishedAt && (!breakdownAt || finishedAt >= breakdownAt) ? finishedAt : null;
    const downtimeMinutes =
        duration(row.duration) ??
        (breakdownAt && validFinishedAt
            ? Math.round((Date.parse(validFinishedAt) - Date.parse(breakdownAt)) / 60000)
            : null);
    return {
        source_no: clean(row.sourceNo),
        source_workshop: clean(row.workshop).toUpperCase(),
        source_machine_code: clean(row.machineCode).toUpperCase(),
        incident_date: row.date || '',
        incident_type: clean(row.incident),
        position: clean(row.position),
        symptom: clean(row.symptom || row.incident),
        breakdown_at: breakdownAt || null,
        finished_at: validFinishedAt,
        downtime_minutes: downtimeMinutes,
        root_cause: clean(row.cause),
        repair_steps: clean(row.steps),
        technician: clean(row.technician),
        recommendation: clean(row.recommendation),
        repair_status:
            validFinishedAt || clean(row.status).toUpperCase() === 'OK'
                ? 'completed'
                : 'in_progress',
        part_name: clean(row.partName),
        part_code: clean(row.partCode),
        replaced_parts_text: clean(row.replaced),
        video_url: /^https?:\/\//i.test(row.video) ? clean(row.video) : null
    };
}

function reviewSnapshot(row) {
    return {
        ...repairSnapshot(row),
        machine_name: clean(row.machineName),
        incident_date_raw: clean(row.incidentDateRaw)
    };
}

function storedRepairSnapshot(record) {
    const part = record.parts?.[0] || {};
    return {
        source_no: clean(record.source_no),
        source_workshop: clean(record.source_workshop).toUpperCase(),
        source_machine_code: clean(record.source_machine_code).toUpperCase(),
        incident_date: record.incident_date || '',
        incident_type: clean(record.incident_type),
        position: clean(record.position),
        symptom: clean(record.symptom),
        breakdown_at: record.breakdown_at || null,
        finished_at: record.finished_at || null,
        downtime_minutes: record.downtime_minutes ?? null,
        root_cause: clean(record.root_cause),
        repair_steps: clean(record.repair_steps),
        technician: clean(record.technician),
        recommendation: clean(record.recommendation),
        repair_status: record.repair_status || '',
        part_name: clean(part.part_name),
        part_code: clean(part.part_code),
        replaced_parts_text: clean(record.replaced_parts_text || part.replaced_detail),
        video_url: record.video_url || null
    };
}

function sameSnapshot(left, right) {
    return Object.keys(right).every((key) => (left?.[key] ?? null) === (right[key] ?? null));
}

function reviewMatchesRow(record, row, issues) {
    if (record.source_snapshot) return sameSnapshot(record.source_snapshot, row.reviewSnapshot);
    const sameText = (left, right) => normalize(left) === normalize(right);
    return (
        sameText(record.source_no, row.sourceNo) &&
        sameText(record.machine_code, row.machineCode) &&
        sameText(record.machine_name, row.machineName) &&
        sameText(record.workshop, row.workshop) &&
        sameText(record.incident_date_raw, row.incidentDateRaw) &&
        sameText(record.incident_type, row.incident) &&
        sameText(record.symptom, row.symptom) &&
        JSON.stringify(record.issues || []) === JSON.stringify(issues)
    );
}

export async function previewRepairGoogleSheet(rows) {
    const data = await getAssetCatalog();
    const priorReview = { records: await getRepairImportRows() };
    const machineByCode = new Map(
        data.assets_machines.map((machine) => [machine.code.toUpperCase(), machine])
    );
    const locationCodes = new Set(
        data.assets_locations
            .filter((location) => location.site_id === 1 && location.location_type === 'area')
            .map((location) => location.code.toUpperCase())
    );
    const importRows = rows.flatMap((row) => {
        const codes = row.machineCodeLines || [];
        const names = row.machineNameLines || [];
        const canSplit =
            codes.length > 1 &&
            codes.length === names.length &&
            new Set(codes).size === codes.length &&
            codes.every(
                (code, index) =>
                    machineByCode.has(code) ||
                    canRegisterHistoryMachine(code, names[index], row.workshop, locationCodes)
            );
        if (!canSplit) return [{ ...row, splitGroupKey: null, splitIndex: 0, splitCount: 1 }];
        return codes.map((machineCode, splitIndex) => ({
            ...row,
            machineCode,
            machineName:
                names[splitIndex] || machineByCode.get(machineCode)?.name || row.machineName,
            splitGroupKey: `${row.sheetRow}:${row.sourceNo}`,
            splitIndex,
            splitCount: codes.length
        }));
    });
    const machineDraftsByCode = new Map();
    for (const row of importRows) {
        if (
            machineByCode.has(row.machineCode) ||
            !canRegisterHistoryMachine(
                row.machineCode,
                row.machineName,
                row.workshop,
                locationCodes
            )
        )
            continue;
        machineDraftsByCode.set(row.machineCode, {
            source_reference: `${sourceGid}:${row.sheetRow}:machine:${row.machineCode}`,
            machine_code: row.machineCode,
            machine_name: row.machineName,
            workshop: row.workshop
        });
    }
    const machineDrafts = [...machineDraftsByCode.values()];
    const identity = (record) =>
        [
            record.source_no,
            parseSourceDate(record.incident_date_raw) || record.incident_date_raw,
            record.machine_code,
            record.incident_type,
            record.symptom
        ]
            .map(normalize)
            .join('|');
    const priorByIdentity = new Map();
    const priorByEvent = new Map();
    const priorByRef = new Map(
        priorReview.records.map((record) => [record.source_reference, record])
    );
    for (const record of priorReview.records) {
        const identityKey = identity(record);
        priorByIdentity.set(identityKey, [...(priorByIdentity.get(identityKey) || []), record]);
        const eventNo = clean(record.source_no);
        if (eventNo) priorByEvent.set(eventNo, [...(priorByEvent.get(eventNo) || []), record]);
    }
    const incomingEventCounts = new Map();
    const splitGroups = new Map();
    for (const row of importRows) {
        const eventNo = clean(row.sourceNo);
        if (eventNo) incomingEventCounts.set(eventNo, (incomingEventCounts.get(eventNo) || 0) + 1);
        if (row.splitGroupKey)
            splitGroups.set(row.splitGroupKey, [
                ...(splitGroups.get(row.splitGroupKey) || []),
                row
            ]);
    }
    const splitParentByGroup = new Map();
    const splitGroupPriorByCode = new Map();
    const splitGroupsWithConflicts = new Set();
    for (const [groupKey, groupRows] of splitGroups) {
        const eventNo = clean(groupRows[0].sourceNo);
        const candidate = (priorByEvent.get(eventNo) || []).find((record) => {
            const previousCodes = new Set(extractMachineCodes(record.machine_code));
            return (
                normalize(record.workshop) === normalize(groupRows[0].workshop) &&
                String(record.incident_date || '').slice(0, 10) === groupRows[0].date &&
                groupRows.every((row) => previousCodes.has(row.machineCode))
            );
        });
        if (candidate) splitParentByGroup.set(groupKey, candidate);

        const candidateRows = priorByEvent.get(eventNo) || [];
        if (!candidateRows.length || (candidate && candidateRows.length === 1)) continue;
        const codes = new Set(groupRows.map((row) => row.machineCode));
        const priorByCode = new Map();
        const matchesThisGroup = candidateRows.every((record) => {
            const previousCodes = extractMachineCodes(record.machine_code);
            const sameContext =
                normalize(record.workshop) === normalize(groupRows[0].workshop) &&
                String(record.incident_date || '').slice(0, 10) === groupRows[0].date;
            if (!sameContext || previousCodes.length !== 1 || !codes.has(previousCodes[0]))
                return false;
            if (priorByCode.has(previousCodes[0])) return false;
            priorByCode.set(previousCodes[0], record);
            return true;
        });
        if (matchesThisGroup) splitGroupPriorByCode.set(groupKey, priorByCode);
        else splitGroupsWithConflicts.add(groupKey);
    }
    const matchedPriorRefs = new Set();
    const usedRows = new Set(priorReview.records.map((record) => Number(record.source_row)));
    let nextRow = Math.max(0, ...usedRows);
    const machines = new Set([...machineByCode.keys(), ...machineDraftsByCode.keys()]);
    const existingRepairs = await readCreatedRepairs();
    const existingByRef = new Map(
        existingRepairs.map((record) => [record.source_reference, record])
    );
    const classified = importRows.map((row) => {
        const candidates =
            priorByIdentity.get(
                identity({
                    source_no: row.sourceNo,
                    incident_date_raw: row.date || row.incidentDateRaw,
                    machine_code: row.machineCode,
                    incident_type: row.incident,
                    symptom: row.symptom
                })
            ) || [];
        const exactPrior =
            candidates.find((record) => !matchedPriorRefs.has(record.source_reference)) || null;
        const splitParent = row.splitGroupKey ? splitParentByGroup.get(row.splitGroupKey) : null;
        const groupedPrior = row.splitGroupKey
            ? splitGroupPriorByCode.get(row.splitGroupKey)?.get(row.machineCode)
            : null;
        const prior =
            exactPrior ||
            (groupedPrior && !matchedPriorRefs.has(groupedPrior.source_reference)
                ? groupedPrior
                : null) ||
            (row.splitIndex === 0 &&
            splitParent &&
            !matchedPriorRefs.has(splitParent.source_reference)
                ? splitParent
                : null);
        const eventCandidates = row.sourceNo
            ? (priorByEvent.get(clean(row.sourceNo)) || []).filter(
                  (record) => !matchedPriorRefs.has(record.source_reference)
              )
            : [];
        const uniqueEventMatch =
            !prior &&
            eventCandidates.length === 1 &&
            (priorByEvent.get(clean(row.sourceNo)) || []).length === 1 &&
            incomingEventCounts.get(clean(row.sourceNo)) === 1
                ? eventCandidates[0]
                : null;
        const matched = prior || uniqueEventMatch;
        const ambiguousEvent = row.splitGroupKey
            ? splitGroupsWithConflicts.has(row.splitGroupKey)
            : !matched && eventCandidates.length > 0;
        if (matched) matchedPriorRefs.add(matched.source_reference);
        const sourceRow =
            matched?.source_row || (usedRows.has(row.sourceRow) ? ++nextRow : row.sourceRow);
        usedRows.add(Number(sourceRow));
        const sourceRef = matched?.source_reference || sourceGid + ':' + sourceRow;
        const sourceSnapshot = repairSnapshot(row);
        const reviewSourceSnapshot = reviewSnapshot(row);
        const issues = [];
        if (!row.sourceNo) issues.push('Thiếu số sự kiện nguồn');
        if (ambiguousEvent)
            issues.push(
                `Sự kiện ${row.sourceNo} đã có dữ liệu khác. Kiểm tra dòng Sheet ${row.sheetRow}: nếu đang sửa sự kiện cũ, đối chiếu ngày và mã máy; nếu là sự cố khác, dùng số sự kiện riêng.`
            );
        if (!machines.has(row.machineCode)) {
            issues.push(
                row.machineCode
                    ? 'Cần xác minh mã thiết bị trước khi bổ sung vào danh mục'
                    : 'Thiếu mã thiết bị trong dữ liệu nguồn'
            );
        }
        if (!row.date) issues.push('Ngày không hợp lệ');
        const repair = existingByRef.get(sourceRef);
        const priorSource = priorByRef.get(sourceRef);
        const hasPendingReview =
            issues.length > 0 &&
            (!priorSource ||
                !reviewMatchesRow(
                    priorSource,
                    {
                        ...row,
                        reviewSnapshot: reviewSourceSnapshot
                    },
                    issues
                ));
        const hasChangedRepair = Boolean(
            repair &&
            (priorSource?.issues?.length ||
                !sameSnapshot(
                    repair.source_snapshot || storedRepairSnapshot(repair),
                    sourceSnapshot
                ))
        );
        const action = issues.length
            ? hasPendingReview
                ? 'review'
                : 'unchanged'
            : repair
              ? hasChangedRepair
                  ? 'update'
                  : 'unchanged'
              : 'create';
        return {
            ...row,
            sourceRow,
            sourceRef,
            sourceSnapshot,
            reviewSourceSnapshot,
            imageCount: matched?.photo_files?.length || splitParent?.photo_files?.length || 0,
            issues,
            action
        };
    });
    const classifiedGroups = new Map();
    for (const row of classified) {
        const key = row.splitGroupKey || `sheet:${row.sheetRow}:${row.sourceNo}`;
        classifiedGroups.set(key, [...(classifiedGroups.get(key) || []), row]);
    }
    const pendingGroups = [...classifiedGroups.values()].filter((groupRows) =>
        groupRows.some((row) => row.action !== 'unchanged')
    );
    const sample = pendingGroups.slice(0, 12).map((groupRows) => {
        const machines = groupRows.map((row) => ({
            code: row.machineCode,
            action: row.action,
            issues: row.issues
        }));
        const issues = [...new Set(groupRows.flatMap((row) => row.issues))];
        const actions = groupRows.reduce(
            (counts, row) => ({ ...counts, [row.action]: (counts[row.action] || 0) + 1 }),
            {}
        );
        const actionSummary = [
            actions.create ? `${actions.create} thêm mới` : null,
            actions.update ? `${actions.update} cập nhật` : null,
            actions.unchanged ? `${actions.unchanged} đã khớp` : null
        ]
            .filter(Boolean)
            .join(' · ');
        return {
            event: groupRows[0].sourceNo,
            row: groupRows[0].sheetRow,
            machines,
            incident: groupRows[0].incident,
            issues,
            action: issues.length ? 'review' : actions.update ? 'update' : 'create',
            actionSummary
        };
    });
    const conflictGroups = [...classifiedGroups.values()].filter((groupRows) =>
        groupRows.some((row) => row.issues.some((issue) => issue.startsWith('Sự kiện ')))
    );
    const unresolvedGroups = [...classifiedGroups.values()].filter((groupRows) =>
        groupRows.some((row) => row.issues.length)
    );
    return {
        total: classified.length,
        pendingGroups: pendingGroups.length,
        create: classified.filter((row) => row.action === 'create').length,
        update: classified.filter((row) => row.action === 'update').length,
        review: classified.filter((row) => row.action === 'review').length,
        unchanged: classified.filter((row) => row.action === 'unchanged').length,
        unresolved: unresolvedGroups.length,
        conflicts: conflictGroups.length,
        machinesToCreate: machineDrafts.length,
        images: classified.filter((row) => row.imageCount).length,
        more: Math.max(0, pendingGroups.length - sample.length),
        sample,
        rows: classified,
        machineDrafts
    };
}

export async function importRepairGoogleSheet(rows) {
    let preview = await previewRepairGoogleSheet(rows);
    if (preview.conflicts)
        throw createDomainError(
            `Có ${preview.conflicts} sự kiện trùng số nhưng không đối chiếu chắc chắn được. Cần kiểm tra Google Sheet trước khi đồng bộ.`
        );
    const machineImport = await importRepairHistoryMachines(
        preview.machineDrafts,
        await getAssetCatalog()
    );
    if (machineImport.created) preview = await previewRepairGoogleSheet(rows);
    const data = await getAssetCatalog();
    const machines = new Map(
        data.assets_machines.map((machine) => [machine.code.toUpperCase(), machine])
    );
    const priorReview = { records: await getRepairImportRows() };
    const priorByRef = new Map(
        priorReview.records.map((record) => [record.source_reference, record])
    );
    const existing = await readCreatedRepairs();
    const existingByRef = new Map(existing.map((record) => [record.source_reference, record]));
    const review = [];
    const repairs = [];
    const splitPhotos = new Map();
    for (const row of preview.rows) {
        const prior = existingByRef.get(row.sourceRef);
        const priorSource = priorByRef.get(row.sourceRef);
        const ownPhotos = priorSource?.photo_files?.length
            ? priorSource.photo_files
            : prior?.photo_files?.length
              ? prior.photo_files
              : null;
        const existingPhotos =
            ownPhotos || (row.splitGroupKey ? splitPhotos.get(row.splitGroupKey) : null) || [];
        const inheritedPhotoSource = row.splitGroupKey
            ? splitPhotos.get(`${row.splitGroupKey}:source`)
            : null;
        const photoSource =
            priorSource?.photo_source || prior?.photo_source || inheritedPhotoSource || null;
        if (row.splitGroupKey && existingPhotos.length && !splitPhotos.has(row.splitGroupKey)) {
            splitPhotos.set(row.splitGroupKey, existingPhotos);
            splitPhotos.set(`${row.splitGroupKey}:source`, photoSource);
        }
        if (row.action === 'unchanged') continue;
        review.push({
            ...priorSource,
            source_reference: row.sourceRef,
            source_no: row.sourceNo,
            source_row: row.sourceRow,
            machine_code: row.machineCode || null,
            machine_name: row.machineName,
            workshop: row.workshop,
            incident_date_raw: row.incidentDateRaw,
            incident_type: row.incident,
            symptom: row.symptom,
            photo_files: existingPhotos,
            source_snapshot: row.reviewSourceSnapshot,
            photo_source: photoSource,
            issues: row.issues
        });
        if (row.issues.length) continue;
        const breakdownAt = localTime(row.date, row.breakdown);
        const finishedAt = localTime(row.date, row.finished);
        const validFinishedAt =
            finishedAt && (!breakdownAt || finishedAt >= breakdownAt) ? finishedAt : null;
        const repairStatus =
            validFinishedAt || clean(row.status).toUpperCase() === 'OK'
                ? 'completed'
                : 'in_progress';
        const now = new Date().toISOString();
        const parts =
            row.partName || row.partCode
                ? [
                      {
                          item_id: null,
                          part_name: row.partName,
                          part_code: row.partCode,
                          quantity: null,
                          replaced_detail: row.replaced
                      }
                  ]
                : [];
        const record = {
            id: prior?.id || null,
            machine_id: machines.get(row.machineCode).id,
            incident_date: row.date,
            incident_type: row.incident,
            position: row.position,
            symptom: row.symptom || row.incident,
            breakdown_at: breakdownAt,
            finished_at: validFinishedAt,
            downtime_minutes:
                duration(row.duration) ??
                (breakdownAt && validFinishedAt
                    ? Math.round((Date.parse(validFinishedAt) - Date.parse(breakdownAt)) / 60000)
                    : null),
            root_cause: row.cause,
            repair_steps: row.steps,
            technician: row.technician,
            recommendation: row.recommendation,
            repair_status: repairStatus,
            parts,
            replaced_parts_text: row.replaced,
            photo_files: existingPhotos,
            photo_source: photoSource,
            photo_url:
                existingPhotos.length && prior?.id
                    ? '/maintenance/repairs/' + prior.id + '/photos'
                    : null,
            video_url: /^https?:\/\//i.test(row.video) ? row.video : null,
            source: 'sheet_import',
            source_reference: row.sourceRef,
            source_no: row.sourceNo,
            source_workshop: row.workshop,
            source_machine_code: row.machineCode,
            source_snapshot: row.sourceSnapshot,
            created_at: prior?.created_at || now,
            updated_at: now
        };
        const previous = prior?.source_snapshot || (prior && storedRepairSnapshot(prior));
        record.partsChanged =
            !previous ||
            ['part_name', 'part_code', 'replaced_parts_text'].some(
                (key) => clean(previous[key]) !== clean(row.sourceSnapshot[key])
            );
        repairs.push(record);
    }
    for (const record of review) priorByRef.set(record.source_reference, record);
    const { photoUpdates, ...images } = await applyGoogleSheetPhotos(preview.rows, [
        ...priorByRef.values()
    ]);
    const changedRefs = new Set(review.map((record) => record.source_reference));
    await saveRepairImportState({
        reviewRows: review,
        repairs,
        photoUpdates: photoUpdates.filter((record) => !changedRefs.has(record.source_reference))
    });
    return {
        total: preview.total,
        create: preview.create,
        update: preview.update,
        review: preview.review,
        unchanged: preview.unchanged,
        unresolved: preview.unresolved,
        machinesCreated: machineImport.created,
        images
    };
}

export async function syncRepairGoogleSheetPhotos(rows) {
    const preview = await previewRepairGoogleSheet(rows);
    if (preview.conflicts)
        throw createDomainError(
            `Có ${preview.conflicts} sự kiện trùng số nhưng không đối chiếu chắc chắn được. Cần kiểm tra Google Sheet trước khi đồng bộ.`
        );
    const review = { records: await getRepairImportRows() };
    const { photoUpdates, ...images } = await applyGoogleSheetPhotos(preview.rows, review.records);
    await saveRepairImportState({ photoUpdates });
    return images;
}
