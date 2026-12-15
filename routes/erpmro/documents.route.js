import express from 'express';
import { createReadStream } from 'node:fs';
import multer from 'multer';
import bcrypt from 'bcrypt';
import { sendKnownApiError } from './api-response.js';
import { upload } from '../../middlewares/upload.middleware.js';
import { findAccountById } from '../../models/account.model.js';
import {
    archiveDocument,
    createDocument,
    getDocumentFile,
    getDocumentLibrary,
    synchronizeDocumentMachineLinks,
    updateDocument
} from '../../services/erpmro/document-library.js';
import { buildSortHeaders, sortRecords } from '../../services/erpmro/table-sort.js';
import { paginate } from '../../services/erpmro/pagination.js';
import { getAssetCatalog } from '../../models/erpmro/asset.model.js';

const router = express.Router();
const documentGroupSortColumns = [
    { key: 'fileCount', label: 'Số tệp', className: 'mro-cell-number' }
];

function receiveDocumentUpload(req, res, next) {
    upload.single('file')(req, res, (error) => {
        if (!error) return next();
        if (error instanceof multer.MulterError) {
            const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
            const message =
                error.code === 'LIMIT_FILE_SIZE' ? 'Tệp vượt quá giới hạn 300 MB.' : error.message;
            return res.status(status).json({ error: message });
        }
        if (error.message?.includes('Invalid file type'))
            return res
                .status(400)
                .json({ error: 'Chỉ nhận tệp PDF hoặc ảnh JPG, PNG, GIF, WebP.' });
        return next(error);
    });
}

function getWorkshopForMachine(machine, locationsById) {
    let location = locationsById.get(String(machine.location_id));
    const visited = new Set();
    while (location && !visited.has(String(location.id))) {
        const locationCode = String(location.code || location.name || '');
        if (/^(?:WS|WORKSHOP)\s*[1-5]$/i.test(locationCode))
            return normalizeWorkshopName(location.name);
        visited.add(String(location.id));
        location =
            location.parent_id == null ? null : locationsById.get(String(location.parent_id));
    }
    return '';
}

function buildDocumentWorkshopOptions(groups, locations) {
    const options = new Map();
    const add = (rawName) => {
        const name = normalizeWorkshopName(rawName);
        if (name) options.set(name.toLocaleLowerCase('vi'), name);
    };
    for (const group of groups) add(group.workshopName);
    for (const location of locations) {
        if (/^(?:WS|WORKSHOP)\s*[1-5]$/i.test(String(location.code || ''))) add(location.name);
    }
    return [...options.values()].sort((left, right) =>
        left.localeCompare(right, 'vi', { numeric: true, sensitivity: 'base' })
    );
}

function buildDocumentMachineOptions(machines, locations) {
    const locationsById = new Map(locations.map((location) => [String(location.id), location]));
    return machines
        .filter((machine) => machine.code)
        .map((machine) => ({
            code: String(machine.code),
            label: [machine.code, machine.name].filter(Boolean).join(' · '),
            workshopName: getWorkshopForMachine(machine, locationsById)
        }))
        .sort((left, right) =>
            left.code.localeCompare(right.code, 'vi', {
                numeric: true,
                sensitivity: 'base'
            })
        );
}

function listFilterOptions(documents, idKey, nameKey) {
    const options = new Map();
    for (const document of documents) {
        const id = document[idKey];
        if (id == null || options.has(String(id))) continue;
        options.set(String(id), { id, name: document[nameKey] });
    }
    return [...options.values()].sort((left, right) =>
        left.name.localeCompare(right.name, 'vi', {
            numeric: true,
            sensitivity: 'base'
        })
    );
}

function selectFilterValue(value, options) {
    const selected = String(value || '');
    return options.some((option) => String(option.id) === selected) ? selected : '';
}

function normalizeWorkshopName(name) {
    const value = String(name || '')
        .replace(/^\s*[1-5]\.\s*/, '')
        .trim();
    return /^other$/i.test(value) ? 'Other' : value;
}

function documentSearchValues(document) {
    return [
        document.title,
        document.fileName,
        document.documentTypeLabel,
        document.teamName,
        document.workshopName,
        document.machineName,
        document.groupName
    ].filter(Boolean);
}

function buildDocumentSearchSuggestions(documents) {
    const suggestions = new Map();
    for (const document of documents) {
        for (const rawValue of documentSearchValues(document)) {
            const value =
                rawValue === document.workshopName
                    ? normalizeWorkshopName(rawValue)
                    : String(rawValue).trim();
            if (value && value !== '—') suggestions.set(value.toLocaleLowerCase('vi'), value);
        }
    }
    return [...suggestions.values()].sort((left, right) =>
        left.localeCompare(right, 'vi', { numeric: true, sensitivity: 'base' })
    );
}

function matchesDocumentSearch(document, search) {
    if (!search) return true;
    return documentSearchValues(document).join(' ').toLocaleLowerCase('vi').includes(search);
}

function contentDisposition(fileName, mode) {
    const fallback = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
    return (
        mode +
        '; filename="' +
        fallback +
        '"; filename*=UTF-8' +
        String.fromCharCode(39, 39) +
        encodeURIComponent(fileName)
    );
}

router.get('/documents', async (req, res, next) => {
    try {
        const [library, assetData] = await Promise.all([getDocumentLibrary(), getAssetCatalog()]);
        const linkedDocuments = await synchronizeDocumentMachineLinks(
            library.documents,
            assetData.assets_machines,
            assetData.assets_locations
        );
        const teams = library.teams;
        const teamOptions = teams.map((team) => ({
            id: team.id,
            name: team.name
        }));
        const teamId = selectFilterValue(req.query.team, teamOptions);
        const teamDocuments = linkedDocuments.filter(
            (document) => !teamId || String(document.teamId) === teamId
        );
        const workshopOptions = listFilterOptions(teamDocuments, 'workshopId', 'workshopName')
            .filter((option) => /^\s*[1-5]\.\s*/.test(option.name))
            .map((option) => ({
                ...option,
                name: normalizeWorkshopName(option.name)
            }));
        const workshopId = selectFilterValue(req.query.workshop, workshopOptions);
        const workshopDocuments = teamDocuments.filter(
            (document) => !workshopId || String(document.workshopId) === workshopId
        );
        const machineOptions = listFilterOptions(workshopDocuments, 'machineId', 'machineName');
        const machineId = selectFilterValue(req.query.machine, machineOptions);
        const machineDocuments = workshopDocuments.filter(
            (document) => !machineId || String(document.machineId) === machineId
        );
        const search = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
        const needle = search.toLocaleLowerCase('vi');
        const searchSuggestions = buildDocumentSearchSuggestions(machineDocuments);
        const filteredDocuments = machineDocuments.filter((document) =>
            matchesDocumentSearch(document, needle)
        );
        const groupsById = new Map();
        for (const document of filteredDocuments) {
            const key = String(document.groupId);
            let group = groupsById.get(key);
            if (!group) {
                group = {
                    groupId: document.groupId,
                    teamId: document.teamId,
                    teamName: document.teamName,
                    workshopId: document.workshopId,
                    workshopName: normalizeWorkshopName(document.workshopName),
                    machineId: document.machineId,
                    machineName: document.machineName,
                    groupName: document.groupName,
                    files: []
                };
                groupsById.set(key, group);
            }
            group.files.push(document);
        }
        const groupedDocuments = [...groupsById.values()].map((group) => ({
            ...group,
            files: group.files.sort((left, right) =>
                left.title.localeCompare(right.title, 'vi', {
                    numeric: true,
                    sensitivity: 'base'
                })
            ),
            fileCount: group.files.length
        }));
        const direction = req.query.dir === 'asc' ? 'asc' : 'desc';
        const documents = sortRecords(groupedDocuments, {
            key: 'fileCount',
            direction,
            valueFor: (group) => group.fileCount,
            compareTieBreak: (left, right) =>
                String(left.teamId).localeCompare(String(right.teamId), 'vi', {
                    numeric: true,
                    sensitivity: 'base'
                }) ||
                String(left.workshopId).localeCompare(String(right.workshopId), 'vi', {
                    numeric: true,
                    sensitivity: 'base'
                }) ||
                String(left.machineId).localeCompare(String(right.machineId), 'vi', {
                    numeric: true,
                    sensitivity: 'base'
                }) ||
                left.groupName.localeCompare(right.groupName, 'vi', {
                    numeric: true,
                    sensitivity: 'base'
                })
        });
        const { rows: visibleDocuments, pagination } = paginate(documents, {
            page: req.query.page,
            path: '/maintenance/documents',
            query: {
                q: search,
                team: teamId,
                workshop: workshopId,
                machine: machineId,
                sort: 'fileCount',
                dir: direction
            },
            label: 'nhóm tài liệu'
        });

        return res.render('erpmro/documents', {
            title: 'Tài liệu',
            layout: 'erpmro',
            erpmroPage: true,
            erpmroDocumentsNav: true,
            documents: visibleDocuments.map((group) => ({
                ...group,
                files: group.files.map((document) => ({
                    ...document,
                    workshopName: normalizeWorkshopName(document.workshopName)
                }))
            })),
            documentTeamChoices: teamOptions,
            documentWorkshopChoices: buildDocumentWorkshopOptions(
                library.groups,
                assetData.assets_locations
            ),
            documentMachineChoices: buildDocumentMachineOptions(
                assetData.assets_machines,
                assetData.assets_locations
            ),
            filterTeams: teamOptions.map((option) => ({
                ...option,
                selected: String(option.id) === teamId
            })),
            filterWorkshops: workshopOptions.map((option) => ({
                ...option,
                selected: String(option.id) === workshopId
            })),
            filterMachines: machineOptions.map((option) => ({
                ...option,
                selected: String(option.id) === machineId
            })),
            search,
            searchSuggestions,
            sort: 'fileCount',
            sortDirection: direction,
            teamId,
            workshopId,
            machineId,
            sortHeaders: buildSortHeaders({
                columns: documentGroupSortColumns,
                sort: 'fileCount',
                direction,
                path: '/maintenance/documents',
                query: {
                    q: search,
                    team: teamId,
                    workshop: workshopId,
                    machine: machineId
                }
            }),
            pagination
        });
    } catch (error) {
        return next(error);
    }
});

router.post('/api/documents', receiveDocumentUpload, async (req, res, next) => {
    try {
        const user = req.user || {};
        const result = await createDocument({
            teamId: req.body?.teamId,
            workshopName: req.body?.workshopName,
            machineName: req.body?.machineName,
            groupName: req.body?.groupName,
            title: req.body?.title,
            documentType: req.body?.documentType,
            file: req.file,
            createdBy: String(user.username || user.name || user.email || user.id || '')
        });
        return res.status(201).json({ success: true, ...result });
    } catch (error) {
        return sendKnownApiError(res, error) || next(error);
    }
});

router.put('/api/documents/:id', receiveDocumentUpload, async (req, res, next) => {
    try {
        const user = req.user || {};
        const result = await updateDocument({
            documentId: req.params.id,
            teamId: req.body?.teamId,
            workshopName: req.body?.workshopName,
            machineName: req.body?.machineName,
            groupName: req.body?.groupName,
            title: req.body?.title,
            documentType: req.body?.documentType,
            file: req.file,
            updatedBy: String(user.username || user.name || user.email || user.id || '')
        });
        return res.json({ success: true, ...result });
    } catch (error) {
        return sendKnownApiError(res, error) || next(error);
    }
});

router.delete('/api/documents/:id', async (req, res, next) => {
    if (!/^\d+$/.test(String(req.params.id)))
        return res.status(404).json({ success: false, message: 'Không tìm thấy tài liệu.' });

    const origin = req.get('origin');
    if (origin) {
        try {
            if (new URL(origin).host !== req.get('host'))
                return res.status(403).json({ success: false, message: 'Yêu cầu không hợp lệ.' });
        } catch {
            return res.status(403).json({ success: false, message: 'Yêu cầu không hợp lệ.' });
        }
    }

    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!password)
        return res.status(400).json({ success: false, message: 'Vui lòng nhập password cấp 2.' });

    try {
        const account = await findAccountById(req.user.id);
        if (
            !account?.is_active ||
            !account.secondary_password_hash ||
            !(await bcrypt.compare(password, account.secondary_password_hash))
        )
            return res.status(403).json({
                success: false,
                message: 'Password cấp 2 không đúng hoặc chưa được thiết lập.'
            });

        const archived = await archiveDocument(req.params.id);
        if (!archived)
            return res.status(404).json({ success: false, message: 'Không tìm thấy tài liệu.' });
        return res.json({ success: true });
    } catch (error) {
        return next(error);
    }
});

router.get('/documents/files/:id', async (req, res, next) => {
    try {
        const file = await getDocumentFile(req.params.id);
        if (!file) return res.sendStatus(404);

        const mode = req.query.download === '1' ? 'attachment' : 'inline';
        res.set({
            'Content-Disposition': contentDisposition(file.fileName, mode),
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'private, max-age=300'
        });
        res.type(file.mimeType);

        const stream = createReadStream(file.absolutePath);
        stream.on('error', (error) => {
            if (error.code === 'ENOENT') return res.sendStatus(404);
            if (res.headersSent) return res.destroy(error);
            return next(error);
        });
        return stream.pipe(res);
    } catch (error) {
        return next(error);
    }
});

export default router;
