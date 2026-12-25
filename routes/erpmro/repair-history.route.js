import { searchSuggestions as collectSuggestions } from '../../services/erpmro/filter-options.js';
import express from 'express';
import {
    importRepairGoogleSheet,
    loadRepairGoogleSheet,
    previewRepairGoogleSheet
} from '../../services/erpmro/repair-google-import.js';
import { sendKnownApiError } from './api-response.js';
import { readRepairImage } from '../../services/erpmro/repair-image.js';
import { sendImageVariant } from './image-response.js';
import { listFilterOptions, selectFilterValue } from '../../services/erpmro/filter-options.js';
import { paginate } from '../../services/erpmro/pagination.js';
import { buildSortHeaders, sortRecords } from '../../services/erpmro/table-sort.js';
import { findRepairImportRow, getRepairHistoryRows } from '../../models/erpmro/repair.model.js';
import { getAssetCatalog } from '../../models/erpmro/asset.model.js';
import { isValidIsoDate } from '../../services/erpmro/date-utils.js';

const router = express.Router();

const repairHistorySortColumns = [
    { key: 'event', label: 'Sự kiện' },
    { key: 'date', label: 'Ngày' },
    { key: 'workshop', label: 'Workshop' },
    { key: 'machine', label: 'Mã máy' },
    { key: 'name', label: 'Tên máy' },
    { key: 'incident', label: 'Sự cố' },
    { key: 'symptom', label: 'Mô tả' },
    { key: 'photos', label: 'Ảnh' },
    { key: 'review', label: 'Đối soát' }
];

function sortValue(record, key) {
    switch (key) {
        case 'event':
            return record.sortEvent;
        case 'date':
            return record.sortDate || null;
        case 'workshop':
            return record.workshopLabel === '—' ? null : record.workshopLabel;
        case 'machine':
            return record.machine_code || null;
        case 'name':
            return record.machine_name || null;
        case 'incident':
            return record.incident_type || null;
        case 'symptom':
            return record.symptom || null;
        case 'photos':
            return record.photo_files.length;
        case 'review':
            return record.needsReview ? 1 : 0;
        default:
            return null;
    }
}

function compareRepairTieBreak(left, right) {
    const leftEvent = left.sortEvent;
    const rightEvent = right.sortEvent;
    if (leftEvent == null && rightEvent != null) return 1;
    if (leftEvent != null && rightEvent == null) return -1;
    if (leftEvent != null && rightEvent != null && leftEvent !== rightEvent)
        return rightEvent - leftEvent;

    const dateOrder = (right.sortDate || 0) - (left.sortDate || 0);
    return dateOrder || Number(right.source_row) - Number(left.source_row) || right.id - left.id;
}

function parseHistoryDate(rawValue, isoValue) {
    const iso = String(isoValue || '')
        .trim()
        .match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (iso)
        return {
            sortDate: Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])),
            label: `${iso[3]}/${iso[2]}/${iso[1]}`
        };

    const match = String(rawValue || '')
        .trim()
        .match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!match) return { sortDate: 0, label: String(rawValue || '—').trim() || '—' };
    const first = Number(match[1]);
    const second = Number(match[2]);
    const day = first > 12 ? first : second > 12 ? second : first;
    const month = first > 12 ? second : second > 12 ? first : second;
    const year = Number(match[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
        date.getUTCFullYear() !== year ||
        date.getUTCMonth() !== month - 1 ||
        date.getUTCDate() !== day
    )
        return { sortDate: 0, label: String(rawValue).trim() };
    return {
        sortDate: date.getTime(),
        label: `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`
    };
}

function parseFilterDate(value) {
    const date = String(value || '').trim();
    return isValidIsoDate(date) ? Date.parse(`${date}T00:00:00Z`) : null;
}

function buildSearchSuggestions(records) {
    const fields = [
        'source_no',
        'machine_code',
        'machine_name',
        'workshop',
        'workshopLabel',
        'incident_type',
        'symptom'
    ];
    return collectSuggestions(records, (record) => fields.map((field) => record[field]));
}

router.get('/api/repair-history/google-preview', async (req, res, next) => {
    try {
        const { rows, fingerprint } = await loadRepairGoogleSheet();
        const {
            total,
            create,
            update,
            review,
            unchanged,
            unresolved,
            conflicts,
            machinesToCreate,
            images,
            pendingGroups,
            more,
            sample
        } = await previewRepairGoogleSheet(rows);
        return res.json({
            total,
            create,
            update,
            review,
            unchanged,
            unresolved,
            conflicts,
            machinesToCreate,
            images,
            pendingGroups,
            more,
            sample,
            fingerprint
        });
    } catch (error) {
        return sendKnownApiError(res, error) || next(error);
    }
});

router.post('/api/repair-history/google-import', async (req, res, next) => {
    try {
        const { rows, fingerprint } = await loadRepairGoogleSheet();
        if (!req.body?.fingerprint || req.body.fingerprint !== fingerprint)
            return res.status(409).json({
                error: 'Google Sheet đã thay đổi. Vui lòng xem trước lại trước khi nhập.'
            });
        return res.json(await importRepairGoogleSheet(rows));
    } catch (error) {
        return sendKnownApiError(res, error) || next(error);
    }
});

router.get('/repair-history', async (req, res, next) => {
    try {
        const [records, data] = await Promise.all([getRepairHistoryRows(), getAssetCatalog()]);
        const byId = new Map(data.assets_machines.map((item) => [Number(item.id), item]));
        const locations = new Map(data.assets_locations.map((item) => [Number(item.id), item]));
        const source = { total: records.length, records };
        const machines = new Map(
            data.assets_machines.map((machine) => [machine.code.toUpperCase(), machine])
        );
        const workshopNames = new Map(
            data.assets_locations
                .filter((location) => location.location_type === 'area')
                .map((location) => [location.code.toUpperCase(), location.name])
        );
        const sourceRows = source.records.map((record) => {
            const machine = record.manual
                ? byId.get(record.machine_id)
                : machines.get(String(record.machine_code || '').toUpperCase());
            if (record.manual) {
                record.machine_code = machine?.code || record.machine_code;
                record.machine_name = machine?.name || record.machine_name;
                record.source_no = 'M-' + record.id;
                let location = locations.get(Number(machine?.location_id));
                const visited = new Set();
                while (location && location.location_type !== 'area' && !visited.has(location.id)) {
                    visited.add(location.id);
                    location = locations.get(Number(location.parent_id));
                }
                record.workshop = location?.location_type === 'area'
                    ? location.code
                    : record.machine_code?.match(/^WS\d+(?=[-_])/i)?.[0];
            }
            const workshopCode = String(record.workshop || '')
                .trim()
                .toUpperCase();
            const issues = [...record.issues];
            const needsReview = issues.length > 0 || !machine;
            const rawDate = String(record.incident_date_raw || '').trim();
            const { sortDate, label: dateLabel } = parseHistoryDate(rawDate, record.incident_date);
            return {
                ...record,
                gallery: record.manual
                    ? `/maintenance/repairs/${record.id}/photos`
                    : `/maintenance/repair-history/${record.source_row}/photos`,
                sortDate,
                sortEvent: /^\d+$/.test(String(record.source_no || '').trim())
                    ? Number(record.source_no)
                    : null,
                eventLabel: String(record.source_no || '').trim() || '—',
                dateLabel,
                machineId: machine?.id,
                workshopCode: workshopCode || null,
                workshopLabel: workshopNames.get(workshopCode) || record.workshop || '—',
                issueLabel:
                    issues.join(' · ') || (!machine ? 'Cần đối chiếu thông tin thiết bị' : ''),
                needsReview
            };
        });
        const workshops = listFilterOptions(sourceRows, 'workshopCode', 'workshopLabel');
        const workshop = selectFilterValue(req.query.workshop, workshops);
        const workshopRows = workshop
            ? sourceRows.filter((row) => row.workshopCode === workshop)
            : sourceRows;
        const status = ['all', 'linked', 'review'].includes(req.query.status)
            ? req.query.status
            : 'all';
        const search = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
        const dateTimestamp =
            typeof req.query.date === 'string' ? parseFilterDate(req.query.date) : null;
        const selectedDate = dateTimestamp === null ? '' : req.query.date.trim();
        const needle = search.toLocaleLowerCase('vi');
        const filtered = workshopRows.filter((record) => {
            return (
                (status === 'all' ||
                    (status === 'linked' ? !!record.machineId : record.needsReview)) &&
                (dateTimestamp === null || record.sortDate === dateTimestamp) &&
                (!needle ||
                    `${record.source_no || ''} ${record.machine_code || ''} ${record.machine_name || ''} ${record.workshop || ''} ${record.workshopLabel || ''} ${record.incident_type || ''} ${record.symptom || ''}`
                        .toLocaleLowerCase('vi')
                        .includes(needle))
            );
        });
        const validSortKeys = new Set(repairHistorySortColumns.map((column) => column.key));
        const sort = validSortKeys.has(req.query.sort) ? req.query.sort : 'event';
        const direction = req.query.dir === 'asc' ? 1 : req.query.dir === 'desc' ? -1 : -1;
        const sortDirection = direction > 0 ? 'asc' : 'desc';
        const sorted = sortRecords(filtered, {
            key: sort,
            direction: sortDirection,
            valueFor: sortValue,
            compareTieBreak: compareRepairTieBreak
        });
        const { rows: visibleRows, pagination } = paginate(sorted, {
            page: req.query.page,
            path: '/maintenance/repair-history',
            query: {
                status,
                workshop,
                q: search,
                date: selectedDate,
                sort,
                dir: direction > 0 ? 'asc' : 'desc'
            },
            label: 'sự kiện'
        });
        const rows = visibleRows.map((record) => ({
            ...record,
            photoCount: record.photo_files.length,
            photoUrl: record.photo_files.length
                ? `${record.gallery}/0?size=thumb`
                : null,
            photoPreviewUrl: record.photo_files.length
                ? `${record.gallery}/0?size=preview`
                : null,
            additionalPhotoCount: Math.max(0, record.photo_files.length - 1)
        }));
        return res.render('erpmro/repair-history', {
            title: 'Lịch sử bảo trì',
            layout: 'erpmro',
            erpmroPage: true,
            erpmroHistoryNav: true,
            erpmroHistoryPage: true,
            rows,
            sortHeaders: buildSortHeaders({
                columns: repairHistorySortColumns,
                sort,
                direction: sortDirection,
                path: '/maintenance/repair-history',
                query: {
                    status: status === 'all' ? '' : status,
                    workshop,
                    q: search,
                    date: selectedDate
                }
            }),
            sort,
            sortDirection,
            total: source.total,
            matched: sourceRows.filter((record) => record.machineId).length,
            reviewCount: sourceRows.filter((record) => record.needsReview).length,
            withPhotos: source.records.filter((record) => record.photo_files.length).length,
            filteredCount: filtered.length,
            search,
            selectedDate,
            workshopOptions: workshops.map((option) => ({
                ...option,
                selected: option.id === workshop
            })),
            searchSuggestions: buildSearchSuggestions(workshopRows),
            status,
            allSelected: status === 'all',
            linkedSelected: status === 'linked',
            reviewSelected: status === 'review',
            pagination
        });
    } catch (error) {
        return next(error);
    }
});

router.get('/repair-history/:sourceRow/photos/:index', async (req, res, next) => {
    try {
        const record = await findRepairImportRow(req.params.sourceRow);
        const index = Number(req.params.index);
        if (!record || !Number.isInteger(index) || index < 0 || index >= record.photo_files.length)
            return res.sendStatus(404);
        const filename = record.photo_files[index].filename;
        return sendImageVariant(res, filename, req.query.size, readRepairImage);
    } catch (error) {
        return next(error);
    }
});

router.get('/repair-history/:sourceRow/photos', async (req, res, next) => {
    try {
        const record = await findRepairImportRow(req.params.sourceRow);
        if (!record?.photo_files?.length) return res.sendStatus(404);
        return res.render('erpmro/repair-photos', {
            title: 'Ảnh lịch sử sửa chữa',
            layout: 'erpmro',
            erpmroPage: true,
            erpmroHistoryNav: true,
            erpmroMachinePage: true,
            record: {
                incident_type: record.incident_type,
                incident_date: record.incident_date_raw
            },
            backUrl: '/maintenance/repair-history',
            machineCode: record.machine_code || record.machine_name,
            photos: record.photo_files.map((photo, index) => ({
                url: `/maintenance/repair-history/${record.source_row}/photos/${index}?size=thumb`,
                previewUrl: `/maintenance/repair-history/${record.source_row}/photos/${index}?size=preview`,
                originalUrl: `/maintenance/repair-history/${record.source_row}/photos/${index}?size=original`,
                number: index + 1
            }))
        });
    } catch (error) {
        return next(error);
    }
});

export default router;
