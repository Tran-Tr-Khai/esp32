import express from 'express';
import { buildMachineDetail } from '../../services/erpmro/machine-detail-view.js';
import {
    getDatabaseAssetData,
    getDatabaseRepairFormData,
    getMachineDetailData
} from '../../services/erpmro/database-data-source.js';
import {
    createMachine,
    importSourceMachines,
    isMaintenanceEligible,
    setMachineImage,
    updateMachine
} from '../../services/erpmro/machine-store.js';
import { readMachineImage, saveMachineImage } from '../../services/erpmro/machine-image.js';
import { readRepairImage } from '../../services/erpmro/repair-image.js';
import { createManualRepair } from '../../services/erpmro/repair-store.js';
import { loadAssetSource, previewAssetImport } from '../../services/erpmro/asset-source.js';
import { sendImageVariant } from './image-response.js';
import { paginate } from '../../services/erpmro/pagination.js';
import { buildSortHeaders, sortRecords } from '../../services/erpmro/table-sort.js';
import { sendGoogleSheetApiError, sendKnownApiError } from './api-response.js';
import { receiveImage } from './image-upload.js';
import {
    getDocumentLibrary,
    synchronizeDocumentMachineLinks
} from '../../services/erpmro/document-library.js';
import { formatMroDate } from '../../services/erpmro/date-utils.js';
import { getAssetMachineById } from '../../models/erpmro/asset.model.js';
import { findRepairRecord } from '../../models/erpmro/repair.model.js';

const router = express.Router();
const machineSortColumns = [
    { key: 'updatedAt', label: 'Ngày cập nhật' },
    { key: 'code', label: 'Mã thiết bị' },
    { key: 'name', label: 'Tên thiết bị / Model' },
    { key: 'type', label: 'Nhóm máy' },
    { key: 'function', label: 'Chức năng' },
    { key: 'dimensions', label: 'Kích thước' },
    { key: 'missing', label: 'Thông tin cần bổ sung' },
    { key: 'site', label: 'Nhà máy' },
    { key: 'location', label: 'Khu vực' },
    { key: 'team', label: 'Nhóm phụ trách' }
];

function machineSortValue(machine, key) {
    switch (key) {
        case 'updatedAt':
            return machine.updated_at || machine.created_at || null;
        case 'code':
            return machine.code;
        case 'name':
            return `${machine.name || ''} ${machine.manufacturer || ''} ${machine.model || ''}`.trim();
        case 'type':
            return machine.machine_type;
        case 'function':
            return machine.function_description;
        case 'dimensions':
            return machine.dimensions;
        case 'missing':
            return machine.hasMissingInfo ? 1 : 0;
        case 'site':
            return machine.siteCode;
        case 'location':
            return machine.locationName === 'Chưa có khu vực' ? null : machine.locationName;
        case 'team':
            return machine.teamName === 'Chưa phân công' ? null : machine.teamName;
        default:
            return null;
    }
}

function getMissingMachineInfo(machine) {
    return [
        [machine.manufacturer, 'Hãng sản xuất'],
        [machine.model, 'Model'],
        [machine.machine_type, 'Nhóm máy'],
        [machine.function_description, 'Chức năng'],
        [machine.dimensions, 'Kích thước']
    ]
        .filter(([value]) => !String(value || '').trim())
        .map(([, label]) => label);
}

function machineSearchValues(machine) {
    return [
        machine.code,
        machine.name,
        machine.machine_type,
        machine.function_description,
        machine.dimensions,
        machine.model
    ].filter(Boolean);
}

function buildMachineSearchSuggestions(machines) {
    const suggestions = new Map();
    for (const machine of machines) {
        for (const rawValue of machineSearchValues(machine)) {
            const value = String(rawValue).trim();
            if (value) suggestions.set(value.toLocaleLowerCase('vi'), value);
        }
    }
    return [...suggestions.values()].sort((left, right) =>
        left.localeCompare(right, 'vi', { numeric: true, sensitivity: 'base' })
    );
}

router.get('/machines', async (req, res, next) => {
    try {
        const data = await getDatabaseAssetData();
        const siteCode = ['PNS1', 'PNS2'].includes(req.query.site) ? req.query.site : 'all';
        const site = data.assets_sites.find((item) => item.code === siteCode);
        const requestedLocationId = Number(req.query.location);
        const locationId =
            Number.isInteger(requestedLocationId) &&
            data.assets_locations.some(
                (item) => item.id === requestedLocationId && (!site || item.site_id === site.id)
            )
                ? requestedLocationId
                : null;
        const requestedTeamId = Number(req.query.team);
        const teamId =
            Number.isInteger(requestedTeamId) &&
            data.assets_teams.some((team) => team.id === requestedTeamId)
                ? requestedTeamId
                : null;
        const search = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
        const needle = search.toLocaleLowerCase('vi');
        const scopedMachines = data.assets_machines.filter(
            (machine) =>
                (siteCode === 'all' ||
                    data.assets_sites.some(
                        (site) => site.id === machine.site_id && site.code === siteCode
                    )) &&
                (locationId === null || machine.location_id === locationId) &&
                (teamId === null || machine.team_id === teamId)
        );
        const searchSuggestions = buildMachineSearchSuggestions(scopedMachines);
        const machines = scopedMachines
            .filter(
                (machine) =>
                    !needle ||
                    machineSearchValues(machine).join(' ').toLocaleLowerCase('vi').includes(needle)
            )
            .map((machine) => {
                const site = data.assets_sites.find((item) => item.id === machine.site_id);
                const location = data.assets_locations.find(
                    (item) => item.id === machine.location_id
                );
                const missingInfo = getMissingMachineInfo(machine);
                return {
                    ...machine,
                    updatedAtLabel: formatMroDate(machine.updated_at || machine.created_at),
                    teamId: machine.team_id || '',
                    siteCode: site?.code,
                    locationName: location?.name || 'Chưa có khu vực',
                    hasMissingInfo: missingInfo.length > 0,
                    missingInfoText: missingInfo.join(' · '),
                    imageUrl: machine.image_filename
                        ? `/maintenance/machines/${machine.id}/image?size=thumb&v=${encodeURIComponent(machine.image_filename)}`
                        : null,
                    teamName:
                        data.assets_teams.find((item) => item.id === machine.team_id)?.name ||
                        'Chưa phân công'
                };
            });
        const validSortKeys = new Set(machineSortColumns.map(({ key }) => key));
        const sort = validSortKeys.has(req.query.sort) ? req.query.sort : 'site';
        const sortDirection = req.query.dir === 'desc' ? 'desc' : 'asc';
        const sortedMachines = sortRecords(machines, {
            key: sort,
            direction: sortDirection,
            valueFor: machineSortValue,
            compareTieBreak: (left, right) =>
                left.siteCode.localeCompare(right.siteCode, 'vi', {
                    numeric: true,
                    sensitivity: 'base'
                }) ||
                left.code.localeCompare(right.code, 'vi', {
                    numeric: true,
                    sensitivity: 'base'
                })
        });
        const sites = data.assets_sites.map((site) => ({
            ...site,
            assetCount: data.assets_machines.filter((machine) => machine.site_id === site.id)
                .length,
            selected: siteCode === site.code
        }));
        const filterLocations = data.assets_locations.map((location) => ({
            ...location,
            selected: location.id === locationId
        }));
        const { rows: visibleMachines, pagination } = paginate(sortedMachines, {
            page: req.query.page,
            path: '/maintenance/machines',
            query: {
                site: siteCode,
                location: locationId || '',
                team: teamId || '',
                q: search,
                sort,
                dir: sortDirection
            },
            label: 'thiết bị'
        });
        return res.render('erpmro/machines', {
            title: 'Danh mục thiết bị',
            layout: 'erpmro',
            erpmroPage: true,
            erpmroMachineListPage: true,
            erpmroMachinesNav: true,
            machines: visibleMachines,
            sortHeaders: buildSortHeaders({
                columns: machineSortColumns.slice(1),
                sort,
                direction: sortDirection,
                path: '/maintenance/machines',
                query: {
                    site: siteCode,
                    location: locationId || '',
                    team: teamId || '',
                    q: search
                }
            }),
            updatedAtSortHeader: buildSortHeaders({
                columns: [machineSortColumns[0]],
                sort,
                direction: sortDirection,
                path: '/maintenance/machines',
                query: {
                    site: siteCode,
                    location: locationId || '',
                    team: teamId || '',
                    q: search
                }
            })[0],
            sort,
            sortDirection,
            sites,
            search,
            searchSuggestions,
            siteCode,
            locationId,
            teamId,
            filterLocations,
            allSitesSelected: siteCode === 'all',
            allTeamsSelected: teamId === null,
            teamFilterOptions: data.assets_teams.map((team) => ({
                ...team,
                selected: team.id === teamId
            })),
            locationOptions: data.assets_locations,
            teamOptions: data.assets_teams.map((team) => ({
                ...team,
                selected: team.code === 'MACHINE'
            })),
            filteredCount: machines.length,
            pagination
        });
    } catch (error) {
        return next(error);
    }
});

router.get('/machines/:id/image', async (req, res, next) => {
    try {
        const machine = await getAssetMachineById(req.params.id);
        if (!machine?.image_filename) return res.sendStatus(404);
        return sendImageVariant(res, machine.image_filename, req.query.size, readMachineImage);
    } catch (error) {
        return next(error);
    }
});

router.get('/repairs/:id/photos/:index', async (req, res, next) => {
    try {
        const record = await findRepairRecord(req.params.id);
        const index = Number(req.params.index);
        if (
            !record ||
            !Number.isInteger(index) ||
            index < 0 ||
            index >= (record.photo_files?.length || 0)
        )
            return res.sendStatus(404);
        const filename = record.photo_files[index].filename;
        return sendImageVariant(res, filename, req.query.size, readRepairImage);
    } catch (error) {
        return next(error);
    }
});

router.get('/repairs/:id/photos', async (req, res, next) => {
    try {
        const record = await findRepairRecord(req.params.id);
        if (!record?.photo_files?.length) return res.sendStatus(404);
        const machine = record.machine_id ? await getAssetMachineById(record.machine_id) : null;
        return res.render('erpmro/repair-photos', {
            title: 'Ảnh lịch sử sửa chữa',
            layout: 'erpmro',
            erpmroPage: true,
            erpmroMachinesNav: true,
            erpmroMachinePage: true,
            record,
            machineCode: machine?.code,
            backUrl: `/maintenance/machines/${machine?.id}#repairs`,
            photos: record.photo_files.map((photo, index) => ({
                url: `/maintenance/repairs/${record.id}/photos/${index}?size=thumb`,
                previewUrl: `/maintenance/repairs/${record.id}/photos/${index}?size=preview`,
                originalUrl: `/maintenance/repairs/${record.id}/photos/${index}?size=original`,
                number: index + 1
            }))
        });
    } catch (error) {
        return next(error);
    }
});

router.post('/machines/:id/image', receiveImage('image'), async (req, res, next) => {
    try {
        const data = await getAssetCatalog();
        const machine = data.assets_machines.find((item) => String(item.id) === req.params.id);
        if (!machine) return res.sendStatus(404);
        if (!req.file) return res.status(400).send('Chọn ảnh trước khi tải lên.');
        const filename = await saveMachineImage(req.file.buffer, machine.id);
        await setMachineImage(machine.id, filename);
        return res.redirect(303, `/maintenance/machines/${machine.id}`);
    } catch (error) {
        if (error.status) return res.status(error.status).send(error.message);
        return next(error);
    }
});

router.post('/api/machines', async (req, res, next) => {
    try {
        const baseData = await getDatabaseAssetData();
        const machine = await createMachine(req.body || {}, baseData);
        return res.status(201).json({
            id: machine.id,
            code: machine.code,
            url: `/maintenance/machines/${machine.id}`
        });
    } catch (error) {
        const response = sendKnownApiError(res, error);
        if (response) return response;
        return next(error);
    }
});

router.put('/api/machines/:id', async (req, res, next) => {
    try {
        const data = await getDatabaseAssetData();
        const machine = await updateMachine(req.params.id, req.body || {}, data);
        return res.json({
            id: machine.id,
            code: machine.code,
            url: `/maintenance/machines/${machine.id}`
        });
    } catch (error) {
        const response = sendKnownApiError(res, error);
        if (response) return response;
        return next(error);
    }
});

router.get('/api/machines/google-preview', async (req, res) => {
    try {
        const [source, data] = await Promise.all([loadAssetSource(), getDatabaseAssetData()]);
        const preview = previewAssetImport(
            source.rows,
            data.assets_machines,
            data.assets_locations
        );
        const pendingRows = preview.rows.filter((row) => ['create', 'update'].includes(row.action));
        const reviewRows = preview.rows.filter((row) => row.action === 'review');
        return res.json({
            fingerprint: source.fingerprint,
            ...preview,
            rows: pendingRows.slice(0, 12),
            more: Math.max(0, pendingRows.length - 12),
            reviewRows: reviewRows.slice(0, 12),
            reviewMore: Math.max(0, reviewRows.length - 12)
        });
    } catch (error) {
        return sendGoogleSheetApiError(
            res,
            error,
            'Không thể tải dữ liệu máy từ Google Sheets. Vui lòng thử lại.'
        );
    }
});

router.post('/api/machines/google-sync', async (req, res) => {
    try {
        if (!/^[a-f0-9]{64}$/.test(String(req.body?.fingerprint || ''))) {
            return res.status(400).json({ error: 'Hãy xem trước Google Sheet trước khi đồng bộ.' });
        }
        const [source, data] = await Promise.all([loadAssetSource(), getDatabaseAssetData()]);
        if (source.fingerprint !== req.body.fingerprint) {
            return res.status(409).json({
                error: 'Google Sheet đã thay đổi. Hãy xem trước lại trước khi đồng bộ.'
            });
        }
        const preview = previewAssetImport(
            source.rows,
            data.assets_machines,
            data.assets_locations
        );
        const report = await importSourceMachines(preview.rows, data);
        return res.json({
            ...report,
            review: preview.review,
            unchanged: preview.unchanged,
            url: '/maintenance/machines?site=PNS1'
        });
    } catch (error) {
        return sendGoogleSheetApiError(
            res,
            error,
            'Không thể đồng bộ dữ liệu máy từ Google Sheets. Vui lòng thử lại.'
        );
    }
});

router.post('/api/machines/:id/repairs', async (req, res, next) => {
    try {
        const data = await getDatabaseRepairFormData();
        const repair = await createManualRepair(req.body || {}, req.params.id, data);
        return res.status(201).json({
            id: repair.id,
            url: `/maintenance/machines/${repair.machine_id}#repairs`
        });
    } catch (error) {
        const response = sendKnownApiError(res, error);
        if (response) return response;
        return next(error);
    }
});

router.get('/machines/:id', async (req, res, next) => {
    try {
        const data = await getMachineDetailData();
        const machine = data.assets_machines.find((item) => String(item.id) === req.params.id);
        if (!machine)
            return res.status(404).render('error', {
                layout: false,
                message: 'Không tìm thấy thiết bị.'
            });
        const documentLibrary = await getDocumentLibrary();
        const linkedDocuments = await synchronizeDocumentMachineLinks(
            documentLibrary.documents,
            data.assets_machines,
            data.assets_locations
        );
        const machineDocuments = linkedDocuments
            .filter((document) =>
                document.linkedMachines.some(
                    (linkedMachineCode) => linkedMachineCode === String(machine.code).toUpperCase()
                )
            )
            .map((document) => ({
                ...document,
                previewUrl: `/maintenance/documents/files/${document.id}`
            }));
        const machineDetail = buildMachineDetail(data, machine);
        const { rows: pageRepairs, pagination } = paginate(machineDetail.repairs, {
            page: req.query.page,
            path: `/maintenance/machines/${machine.id}`,
            label: 'sự kiện'
        });
        return res.render('erpmro/machine', {
            title: `${machine.code} · Bảo trì`,
            layout: 'erpmro',
            erpmroPage: true,
            erpmroMachinesNav: true,
            erpmroMachinePage: true,
            ...machineDetail,
            repairs: pageRepairs,
            repairCount: machineDetail.repairs.length,
            pagination,
            documents: machineDocuments,
            partOptions: data.parts_items,
            machineOptions: data.assets_machines.filter(isMaintenanceEligible).map((item) => {
                const siteCode =
                    data.assets_sites.find((site) => site.id === item.site_id)?.code || '';
                return {
                    id: item.id,
                    code: item.code,
                    name: item.name,
                    siteCode,
                    selected: item.id === machine.id,
                    searchText: `${item.code} ${item.name} ${siteCode}`.toLocaleLowerCase('vi')
                };
            })
        });
    } catch (error) {
        return next(error);
    }
});

export default router;
