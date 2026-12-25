import { createHash, randomUUID } from 'node:crypto';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { documentStorageDirectory } from '../../config/erpmro-storage.config.js';
import {
    archiveDocumentRecord,
    createDocumentRecord,
    getApprovedDocumentRevision,
    getDocumentLibraryRows,
    getDocumentMachineLinks,
    updateDocumentRecord
} from '../../models/erpmro/document.model.js';
import { createDomainError } from './domain-error.js';

const storageDirectory = documentStorageDirectory;
const contentTypes = {
    '.gif': 'image/gif',
    '.jpeg': 'image/jpeg',
    '.jpg': 'image/jpeg',
    '.pdf': 'application/pdf',
    '.png': 'image/png',
    '.webp': 'image/webp'
};
const documentTypeLabels = {
    drawing: 'Bản vẽ',
    manual: 'Hướng dẫn sử dụng',
    other: 'Khác',
    parts_book: 'Parts Book',
    procedure: 'Quy trình',
    repair_report: 'Báo cáo sửa chữa'
};
const documentTypes = new Set(Object.keys(documentTypeLabels));
const automaticMachineLinkPurpose = 'auto_substring_match';
const machineMatchStopWords = new Set([
    'AND',
    'COMMON',
    'GENERAL',
    'LINE',
    'LIEU',
    'MACHINE',
    'MACHINES',
    'MC',
    'NO',
    'SHARED',
    'TAI',
    'CHUNG',
    'TYPE',
    'UNIT'
]);

function cleanDocumentGrouping({ teamId, workshopName, machineName, groupName }) {
    const selectedTeamId = Number(teamId);
    const cleanWorkshopName = String(workshopName || '').trim() || null;
    const rawMachineName = String(machineName || '').trim();
    const cleanMachineName =
        rawMachineName.toLocaleLowerCase('vi') === 'tài liệu chung' ? null : rawMachineName || null;
    const cleanGroupName = String(groupName || '').trim();
    if (!Number.isSafeInteger(selectedTeamId) || selectedTeamId <= 0)
        throw createDomainError('Chọn nhóm phụ trách.');
    if (!cleanGroupName || cleanGroupName.length > 300)
        throw createDomainError('Tên nhóm tài liệu không hợp lệ.');
    if (cleanWorkshopName?.length > 300 || cleanMachineName?.length > 300)
        throw createDomainError('Tên workshop hoặc máy vượt quá 300 ký tự.');
    if (cleanMachineName && !cleanWorkshopName)
        throw createDomainError('Chọn workshop trước khi chọn máy.');
    return {
        teamId: selectedTeamId,
        workshopName: cleanWorkshopName,
        machineName: cleanMachineName,
        groupName: cleanGroupName
    };
}

export async function createDocument({
    teamId,
    workshopName,
    machineName,
    groupName,
    title,
    documentType,
    file,
    createdBy
}) {
    const grouping = cleanDocumentGrouping({
        teamId,
        workshopName,
        machineName,
        groupName
    });
    const cleanTitle = String(title || '').trim();
    if (!cleanTitle || cleanTitle.length > 300)
        throw createDomainError('Tên tài liệu không hợp lệ.');
    if (!documentTypes.has(documentType)) throw createDomainError('Chọn loại tài liệu hợp lệ.');
    if (!file?.buffer?.length) throw createDomainError('Chọn tệp cần tải lên.');

    const fileName = path
        .basename(String(file.originalname || '').replace(/\\/g, '/'))
        .replace(/[\u0000-\u001f\u007f]/g, '')
        .trim();
    if (!fileName || fileName.length > 300)
        throw createDomainError('Tên tệp không hợp lệ hoặc vượt quá 300 ký tự.');

    const extension = path.extname(fileName).toLowerCase();
    const mimeType = contentTypes[extension];
    if (!mimeType || file.mimetype !== mimeType)
        throw createDomainError('Chỉ nhận tệp PDF hoặc ảnh JPG, PNG, GIF, WebP.');

    const storageKey = `uploads/${randomUUID()}${extension}`;
    const absolutePath = path.resolve(storageDirectory, storageKey);
    if (!absolutePath.startsWith(storageDirectory + path.sep))
        throw createDomainError('Đường dẫn lưu tệp không hợp lệ.');

    const checksum = createHash('sha256').update(file.buffer).digest('hex');
    await mkdir(path.dirname(absolutePath), { recursive: true });
    try {
        await writeFile(absolutePath, file.buffer, { flag: 'wx' });
        const document = await createDocumentRecord({
            ...grouping,
            title: cleanTitle,
            documentType,
            fileName,
            mimeType,
            fileSize: file.buffer.length,
            storageKey,
            checksum,
            createdBy
        });
        if (document.reason === 'team_not_found')
            throw createDomainError('Nhóm phụ trách không tồn tại hoặc đã bị tắt.');
        return document;
    } catch (error) {
        await rm(absolutePath, { force: true }).catch(() => {});
        throw error;
    }
}

export async function archiveDocument(documentId) {
    const id = Number(documentId);
    if (!Number.isSafeInteger(id) || id <= 0) return false;
    return archiveDocumentRecord(id);
}

export async function updateDocument({
    documentId,
    teamId,
    workshopName,
    machineName,
    groupName,
    title,
    documentType,
    file,
    updatedBy
}) {
    const id = Number(documentId);
    const grouping = cleanDocumentGrouping({
        teamId,
        workshopName,
        machineName,
        groupName
    });
    const cleanTitle = String(title || '').trim();
    if (!Number.isSafeInteger(id) || id <= 0) throw createDomainError('Tài liệu không hợp lệ.');
    if (!cleanTitle || cleanTitle.length > 300)
        throw createDomainError('Tên tài liệu không hợp lệ.');
    if (!documentTypes.has(documentType)) throw createDomainError('Chọn loại tài liệu hợp lệ.');

    let uploadedFile = null;
    if (file) {
        const fileName = path
            .basename(String(file.originalname || '').replace(/\\/g, '/'))
            .replace(/[\u0000-\u001f\u007f]/g, '')
            .trim();
        if (!file.buffer?.length || !fileName || fileName.length > 300)
            throw createDomainError('Tệp không hợp lệ hoặc tên tệp vượt quá 300 ký tự.');

        const extension = path.extname(fileName).toLowerCase();
        const mimeType = contentTypes[extension];
        if (!mimeType || file.mimetype !== mimeType)
            throw createDomainError('Chỉ nhận tệp PDF hoặc ảnh JPG, PNG, GIF, WebP.');

        const storageKey = `uploads/${randomUUID()}${extension}`;
        const absolutePath = path.resolve(storageDirectory, storageKey);
        if (!absolutePath.startsWith(storageDirectory + path.sep))
            throw createDomainError('Đường dẫn lưu tệp không hợp lệ.');
        uploadedFile = {
            fileName,
            mimeType,
            storageKey,
            absolutePath,
            checksum: createHash('sha256').update(file.buffer).digest('hex'),
            size: file.buffer.length,
            buffer: file.buffer
        };
    }

    try {
        if (uploadedFile) {
            await mkdir(path.dirname(uploadedFile.absolutePath), { recursive: true });
            await writeFile(uploadedFile.absolutePath, uploadedFile.buffer, {
                flag: 'wx'
            });
        }
        const result = await updateDocumentRecord({
            documentId: id,
            ...grouping,
            title: cleanTitle,
            documentType,
            revision: uploadedFile
                ? {
                      fileName: uploadedFile.fileName,
                      mimeType: uploadedFile.mimeType,
                      fileSize: uploadedFile.size,
                      storageKey: uploadedFile.storageKey,
                      checksum: uploadedFile.checksum,
                      updatedBy
                  }
                : null
        });
        if (result.reason === 'document_not_found')
            throw createDomainError('Tài liệu không tồn tại hoặc đã bị xóa.');
        if (result.reason === 'team_not_found')
            throw createDomainError('Nhóm phụ trách không tồn tại hoặc đã bị tắt.');
        return result;
    } catch (error) {
        if (uploadedFile) await rm(uploadedFile.absolutePath, { force: true }).catch(() => {});
        throw error;
    }
}

function formatFileSize(bytes) {
    const size = Number(bytes) || 0;
    if (size >= 1024 * 1024) return (size / (1024 * 1024)).toFixed(1) + ' MB';
    if (size >= 1024) return Math.round(size / 1024) + ' KB';
    return size + ' B';
}

function makeFile(row) {
    const extension = path.extname(row.file_name || '').toLowerCase();
    const mimeType =
        Object.values(contentTypes).includes(row.mime_type) &&
        row.mime_type !== 'application/octet-stream'
            ? row.mime_type
            : contentTypes[extension] || 'application/octet-stream';
    return {
        id: Number(row.id),
        title: row.title,
        documentType: row.document_type,
        revisionNo: row.revision_no,
        revisionStatus: row.revision_status,
        fileName: row.file_name,
        fileType: mimeType.startsWith('image/') ? 'image' : 'document',
        typeLabel:
            mimeType === 'application/pdf'
                ? 'PDF'
                : mimeType.startsWith('image/')
                  ? 'Hình ảnh'
                  : 'Tệp',
        documentTypeLabel: documentTypeLabels[row.document_type] || 'Khác',
        mimeType,
        fileSize: Number(row.file_size) || 0,
        fileSizeLabel: formatFileSize(row.file_size),
        available: Boolean(row.storage_key),
        storageKey: row.storage_key
    };
}

export async function getDocumentLibrary() {
    const { teams: assetTeams, groups, files } = await getDocumentLibraryRows();

    const teamSortOrder = new Map([
        ['AUTOMATION', 1],
        ['ELECTRICAL', 2],
        ['WATER_TREATMENT', 3],
        ['MECHANICAL', 4],
        ['MACHINE', 5]
    ]);
    const teams = assetTeams
        .map((team) => ({
            id: Number(team.id),
            code: team.code,
            name: team.name,
            sortOrder: teamSortOrder.get(team.code) || 100 + Number(team.id)
        }))
        .sort((left, right) => left.sortOrder - right.sortOrder);
    const teamsById = new Map(teams.map((team) => [team.id, team]));
    const normalizedGroups = groups.map((row) => {
        const team = teamsById.get(Number(row.team_id));
        if (!team)
            throw new Error(`Document group ${row.id} references missing team ${row.team_id}.`);
        return {
            id: Number(row.id),
            teamId: team.id,
            teamName: team.name,
            workshopId:
                row.workshop_name == null ? null : JSON.stringify([team.id, row.workshop_name]),
            workshopName: row.workshop_name,
            machineId:
                row.machine_name == null
                    ? null
                    : JSON.stringify([team.id, row.workshop_name, row.machine_name]),
            machineName: row.machine_name,
            groupId: Number(row.id),
            groupName: row.group_name,
            sortOrder: Number(row.sort_order) || 0
        };
    });
    const groupsById = new Map(normalizedGroups.map((group) => [group.id, group]));
    const documents = files.map((row) => {
        const group = groupsById.get(Number(row.group_id));
        if (!group) throw new Error(`Document ${row.id} references missing group ${row.group_id}.`);
        return {
            ...makeFile(row),
            teamId: group.teamId,
            teamName: group.teamName,
            workshopId: group.workshopId,
            workshopName: group.workshopName,
            machineId: group.machineId,
            machineName: group.machineName,
            groupId: group.groupId,
            groupName: group.groupName
        };
    });
    return {
        available: true,
        teams,
        groups: normalizedGroups,
        documents
    };
}

function normalizeMachineMatchText(value) {
    return String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLocaleUpperCase('vi')
        .replace(/[^A-Z0-9]+/g, ' ')
        .trim()
        .replace(/\s+/g, ' ');
}

function workshopCodeFromName(value) {
    const normalized = normalizeMachineMatchText(value);
    const workshop = normalized.match(/\bWORKSHOP\s*([1-4])\b/);
    if (workshop) return `WS${workshop[1]}`;
    const code = normalized.match(/\bWS\s*([1-4])\b/);
    return code ? `WS${code[1]}` : null;
}

function machineWorkshopCode(machine, locationsById) {
    const codePrefix = String(machine.code || '').match(/^(WS[1-4])[-_]/i);
    if (codePrefix) return codePrefix[1].toUpperCase();
    let location = locationsById.get(String(machine.location_id));
    const seen = new Set();
    while (location && !seen.has(String(location.id))) {
        const code = workshopCodeFromName(location.code) || workshopCodeFromName(location.name);
        if (code) return code;
        seen.add(String(location.id));
        location =
            location.parent_id == null ? null : locationsById.get(String(location.parent_id));
    }
    return null;
}

function machineMatchTerms(value) {
    return normalizeMachineMatchText(value)
        .split(' ')
        .filter((token) => token.length >= 3 && !machineMatchStopWords.has(token));
}

function matchDocumentMachines(document, machines, locationsById) {
    const normalizedMachineName = normalizeMachineMatchText(document.machineName);
    const exactMatches = machines.filter(
        (machine) => normalizeMachineMatchText(machine.code) === normalizedMachineName
    );
    if (exactMatches.length) return exactMatches;

    const terms = machineMatchTerms(document.machineName);
    if (!terms.length) return [];
    const workshopCode = workshopCodeFromName(document.workshopName);
    return machines
        .filter((machine) => {
            if (workshopCode && machineWorkshopCode(machine, locationsById) !== workshopCode)
                return false;
            const searchable = normalizeMachineMatchText(
                [
                    machine.code,
                    machine.name,
                    machine.group_code,
                    machine.machine_type,
                    machine.model
                ].join(' ')
            );
            return terms.some((term) => searchable.includes(term));
        })
        .sort((left, right) =>
            String(left.code || '').localeCompare(String(right.code || ''), 'vi', {
                numeric: true,
                sensitivity: 'base'
            })
        );
}

export async function linkDocumentsToMachines(documents, machines, locations) {
    const eligibleMachines = (machines || []).filter((machine) => machine.code);
    const locationsById = new Map(
        (locations || []).map((location) => [String(location.id), location])
    );
    const desired = new Map();
    const documentsById = new Map(documents.map((document) => [Number(document.id), document]));
    const machinesById = new Map(eligibleMachines.map((machine) => [Number(machine.id), machine]));
    for (const document of documents) {
        const matches = matchDocumentMachines(document, eligibleMachines, locationsById);
        for (const machine of matches)
            desired.set(`${Number(document.id)}|${Number(machine.id)}`, {
                documentId: Number(document.id),
                machineId: Number(machine.id)
            });
    }

    const linkRows = await getDocumentMachineLinks(
        documents.map((document) => Number(document.id))
    );
    const linkedCodesByDocument = new Map();
    for (const row of linkRows) {
        if (!row.machine_code || row.purpose === automaticMachineLinkPurpose) continue;
        const codes = linkedCodesByDocument.get(Number(row.document_id)) || new Set();
        codes.add(String(row.machine_code).toUpperCase());
        linkedCodesByDocument.set(Number(row.document_id), codes);
    }
    for (const link of desired.values()) {
        const document = documentsById.get(link.documentId);
        const machine = machinesById.get(link.machineId);
        if (!document || !machine?.code) continue;
        const codes = linkedCodesByDocument.get(link.documentId) || new Set();
        codes.add(String(machine.code).toUpperCase());
        linkedCodesByDocument.set(link.documentId, codes);
    }
    return documents.map((document) => ({
        ...document,
        linkedMachines: [...(linkedCodesByDocument.get(Number(document.id)) || [])].sort(
            (left, right) =>
                left.localeCompare(right, 'vi', {
                    numeric: true,
                    sensitivity: 'base'
                })
        )
    }));
}

export async function getDocumentFile(documentId) {
    const id = Number(documentId);
    if (!Number.isSafeInteger(id) || id <= 0) return null;

    const revision = await getApprovedDocumentRevision(id);
    if (!revision?.storage_key) return null;

    const root = path.resolve(storageDirectory);
    const absolutePath = path.resolve(root, revision.storage_key);
    if (!absolutePath.startsWith(root + path.sep)) return null;
    try {
        const fileStat = await stat(absolutePath);
        if (!fileStat.isFile() || fileStat.size !== Number(revision.file_size)) return null;
    } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
    }

    const extension = path.extname(revision.file_name || '').toLowerCase();
    return {
        absolutePath,
        fileName: revision.file_name || 'document-' + id,
        mimeType:
            Object.values(contentTypes).includes(revision.mime_type) &&
            revision.mime_type !== 'application/octet-stream'
                ? revision.mime_type
                : contentTypes[extension] || 'application/octet-stream'
    };
}
