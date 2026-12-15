import { query, withTransaction } from '../../utils/postgres.js';

export async function getDocumentLibraryRows() {
    const [teamResult, groupResult, fileResult] = await Promise.all([
        query('SELECT id, code, name FROM erpmro.assets_teams ORDER BY id'),
        query(
            'SELECT id, team_id, workshop_name, machine_name, group_name, sort_order ' +
                'FROM erpmro.documents_groups ' +
                'ORDER BY team_id, sort_order, workshop_name, machine_name, group_name, id'
        ),
        query(
            [
                'SELECT file.id, file.title, file.document_type, file.group_id,',
                'revision.revision_no, revision.status AS revision_status,',
                'revision.file_name, revision.file_size, revision.mime_type, revision.storage_key',
                'FROM erpmro.documents_files file',
                'LEFT JOIN LATERAL (',
                'SELECT item.revision_no, item.status, item.file_name, item.file_size, item.mime_type, item.storage_key',
                'FROM erpmro.documents_revisions item',
                "WHERE item.document_id = file.id AND item.status = 'approved'",
                'ORDER BY item.created_at DESC, item.id DESC LIMIT 1',
                ') revision ON TRUE',
                'WHERE file.is_active = TRUE',
                'ORDER BY file.title, file.id'
            ].join(' ')
        )
    ]);

    return {
        teams: teamResult.rows,
        groups: groupResult.rows,
        files: fileResult.rows
    };
}

async function findOrCreateDocumentGroup(client, { teamId, workshopName, machineName, groupName }) {
    const team = await client.query(
        'SELECT id FROM erpmro.assets_teams WHERE id = $1 AND is_active = TRUE',
        [teamId]
    );
    if (!team.rowCount) return null;

    const values = [teamId, workshopName, machineName, groupName];
    const existing = await client.query(
        [
            'SELECT id FROM erpmro.documents_groups',
            'WHERE team_id = $1',
            'AND workshop_name IS NOT DISTINCT FROM $2',
            'AND machine_name IS NOT DISTINCT FROM $3',
            'AND group_name = $4 LIMIT 1'
        ].join(' '),
        values
    );
    if (existing.rowCount) return Number(existing.rows[0].id);

    const inserted = await client.query(
        [
            'INSERT INTO erpmro.documents_groups',
            '(team_id, workshop_name, machine_name, group_name)',
            'VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING id'
        ].join(' '),
        values
    );
    if (inserted.rowCount) return Number(inserted.rows[0].id);

    const raced = await client.query(
        [
            'SELECT id FROM erpmro.documents_groups',
            'WHERE team_id = $1',
            'AND workshop_name IS NOT DISTINCT FROM $2',
            'AND machine_name IS NOT DISTINCT FROM $3',
            'AND group_name = $4 LIMIT 1'
        ].join(' '),
        values
    );
    return raced.rowCount ? Number(raced.rows[0].id) : null;
}

export async function createDocumentRecord({
    teamId,
    workshopName,
    machineName,
    groupName,
    title,
    documentType,
    fileName,
    mimeType,
    fileSize,
    storageKey,
    checksum,
    createdBy
}) {
    return withTransaction(async (client) => {
        const groupId = await findOrCreateDocumentGroup(client, {
            teamId,
            workshopName,
            machineName,
            groupName
        });
        if (!groupId) return { reason: 'team_not_found' };

        const documentResult = await client.query(
            [
                'INSERT INTO erpmro.documents_files',
                '(title, document_type, group_id, is_active)',
                'VALUES ($1, $2, $3, TRUE) RETURNING id'
            ].join(' '),
            [title, documentType, groupId]
        );
        const documentId = documentResult.rows[0].id;

        await client.query(
            [
                'INSERT INTO erpmro.documents_revisions',
                '(document_id, revision_no, file_name, mime_type, file_size, storage_key, checksum, status, effective_from, approved_by, approved_at)',
                "VALUES ($1, '1', $2, $3, $4, $5, $6, 'approved', CURRENT_DATE, $7, now())"
            ].join(' '),
            [documentId, fileName, mimeType, fileSize, storageKey, checksum, createdBy || null]
        );

        return { id: Number(documentId), groupId };
    });
}

export async function archiveDocumentRecord(documentId) {
    const { rows } = await query(
        [
            'UPDATE erpmro.documents_files',
            'SET is_active = FALSE, updated_at = now()',
            'WHERE id = $1 AND is_active = TRUE',
            'RETURNING id'
        ].join(' '),
        [documentId]
    );
    return rows.length > 0;
}

export async function updateDocumentRecord({
    documentId,
    teamId,
    workshopName,
    machineName,
    groupName,
    title,
    documentType,
    revision
}) {
    return withTransaction(async (client) => {
        const documentResult = await client.query(
            'SELECT id FROM erpmro.documents_files WHERE id = $1 AND is_active = TRUE FOR UPDATE',
            [documentId]
        );
        if (!documentResult.rowCount) return { reason: 'document_not_found' };

        const targetGroupId = await findOrCreateDocumentGroup(client, {
            teamId,
            workshopName,
            machineName,
            groupName
        });
        if (!targetGroupId) return { reason: 'team_not_found' };

        await client.query(
            [
                'UPDATE erpmro.documents_files',
                'SET title = $2, document_type = $3, group_id = $4, updated_at = now()',
                'WHERE id = $1'
            ].join(' '),
            [documentId, title, documentType, targetGroupId]
        );

        if (revision) {
            const { rows: revisions } = await client.query(
                'SELECT revision_no FROM erpmro.documents_revisions WHERE document_id = $1 FOR UPDATE',
                [documentId]
            );
            const existingNumbers = new Set(
                revisions.map((item) => Number(item.revision_no)).filter(Number.isSafeInteger)
            );
            let revisionNumber = 1;
            while (existingNumbers.has(revisionNumber)) revisionNumber += 1;

            await client.query(
                "UPDATE erpmro.documents_revisions SET status = 'superseded' WHERE document_id = $1 AND status = 'approved'",
                [documentId]
            );
            await client.query(
                [
                    'INSERT INTO erpmro.documents_revisions',
                    '(document_id, revision_no, file_name, mime_type, file_size, storage_key, checksum, status, effective_from, approved_by, approved_at)',
                    "VALUES ($1, $2, $3, $4, $5, $6, $7, 'approved', CURRENT_DATE, $8, now())"
                ].join(' '),
                [
                    documentId,
                    String(revisionNumber),
                    revision.fileName,
                    revision.mimeType,
                    revision.fileSize,
                    revision.storageKey,
                    revision.checksum,
                    revision.updatedBy || null
                ]
            );
        }

        return { id: documentId };
    });
}

export async function reconcileAutomaticMachineLinks(links, purpose) {
    const desired = new Map(
        links.map((link) => [
            `${Number(link.documentId)}|${Number(link.machineId)}`,
            {
                documentId: Number(link.documentId),
                machineId: Number(link.machineId)
            }
        ])
    );

    await withTransaction(async (client) => {
        const { rows } = await client.query(
            'SELECT document_id, machine_id FROM erpmro.documents_machine_links ' +
                'WHERE purpose = $1 FOR UPDATE',
            [purpose]
        );
        const existing = new Map(
            rows.map((row) => [
                `${Number(row.document_id)}|${Number(row.machine_id)}`,
                {
                    documentId: Number(row.document_id),
                    machineId: Number(row.machine_id)
                }
            ])
        );
        const stale = [...existing.entries()].filter(([key]) => !desired.has(key));
        const missing = [...desired.entries()].filter(([key]) => !existing.has(key));

        for (const [, link] of stale)
            await client.query(
                'DELETE FROM erpmro.documents_machine_links ' +
                    'WHERE document_id = $1 AND machine_id = $2 AND purpose = $3',
                [link.documentId, link.machineId, purpose]
            );
        for (const [, link] of missing)
            await client.query(
                [
                    'INSERT INTO erpmro.documents_machine_links',
                    '(document_id, machine_id, purpose)',
                    'VALUES ($1, $2, $3) ON CONFLICT DO NOTHING'
                ].join(' '),
                [link.documentId, link.machineId, purpose]
            );
    });
}

export async function getDocumentMachineLinks(documentIds) {
    if (!documentIds.length) return [];
    const { rows } = await query(
        [
            'SELECT link.document_id, asset.code AS machine_code',
            'FROM erpmro.documents_machine_links link',
            'JOIN erpmro.assets_machines asset ON asset.id = link.machine_id',
            'WHERE link.document_id = ANY($1::bigint[])'
        ].join(' '),
        [documentIds]
    );
    return rows;
}

export async function getApprovedDocumentRevision(documentId) {
    const { rows } = await query(
        [
            'SELECT revision.storage_key, revision.file_name, revision.file_size, revision.mime_type',
            'FROM erpmro.documents_files file',
            'JOIN erpmro.documents_revisions revision',
            "ON revision.document_id = file.id AND revision.status = 'approved'",
            'WHERE file.id = $1 AND file.is_active = TRUE',
            'ORDER BY revision.created_at DESC, revision.id DESC LIMIT 1'
        ].join(' '),
        [documentId]
    );
    return rows[0] || null;
}
