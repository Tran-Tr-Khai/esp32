import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';

async function main() {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    dotenv.config({ path: path.join(root, '.env'), quiet: true });

    const apply = process.argv.includes('--apply');
    const readJson = async (relativePath) =>
        JSON.parse(await readFile(path.join(root, relativePath), 'utf8'));
    const [repairStore, reviewStore] = await Promise.all([
        readJson('var/erpmro/repairs.json'),
        readJson('var/erpmro/repair-import-review.json')
    ]);
    const repairs = Array.isArray(repairStore.records) ? repairStore.records : [];
    const reviews = Array.isArray(reviewStore.records) ? reviewStore.records : [];
    const repairsByReference = new Map(repairs.map((record) => [record.source_reference, record]));
    const references = reviews.map((record) => record.source_reference);
    if (
        references.some((reference) => !reference) ||
        new Set(references).size !== references.length ||
        repairs.some(
            (record) => !record.source_reference || !references.includes(record.source_reference)
        )
    )
        throw new Error(
            'Repair source references are missing, duplicated, or do not match review rows.'
        );

    const configuredUrl = process.env.POSTGRES_DATABASE_URL || process.env.DATABASE_URL;
    if (!configuredUrl)
        throw new Error('POSTGRES_DATABASE_URL or DATABASE_URL is missing from .env');
    const connectionString = configuredUrl.replace('postgresql+asyncpg://', 'postgresql://');
    const targetUrl = new URL(connectionString);
    const targetDatabase = targetUrl.pathname.replace(/^\/+|\/+$/g, '');
    if (
        !['localhost', '127.0.0.1'].includes(targetUrl.hostname) ||
        targetUrl.port !== '5433' ||
        targetDatabase !== 'iot_platform'
    )
        throw new Error(
            'Refusing database change: expected the local staging Docker database at localhost:5433/iot_platform.'
        );

    const { Pool } = pg;
    const expectedRole = decodeURIComponent(targetUrl.username);
    const pool = new Pool({ connectionString, connectionTimeoutMillis: 5000 });
    const now = new Date().toISOString();

    try {
        const client = await pool.connect();
        try {
            const target = await client.query(
                'SELECT current_database() AS database, current_user AS role, ' +
                    'inet_server_addr()::text AS server_address'
            );
            if (
                target.rows[0]?.database !== targetDatabase ||
                target.rows[0]?.role !== expectedRole
            )
                throw new Error('Refusing import: connected to an unexpected database or role.');

            const schemas = await client.query(
                'SELECT schema_name FROM information_schema.schemata ' +
                    "WHERE schema_name IN ('auth','erpmro') ORDER BY schema_name"
            );
            if (schemas.rowCount !== 2)
                throw new Error('Expected local staging schemas auth and erpmro.');

            const requiredColumns = {
                assets_machines: ['id'],
                parts_items: ['id'],
                maintenance_repair_records: [
                    'id',
                    'machine_id',
                    'source',
                    'source_reference',
                    'source_gid',
                    'source_row',
                    'source_no',
                    'source_workshop',
                    'source_machine_code',
                    'machine_name_snapshot',
                    'incident_date',
                    'incident_date_raw',
                    'incident_type',
                    'position',
                    'symptom',
                    'breakdown_at',
                    'finished_at',
                    'downtime_minutes',
                    'root_cause',
                    'repair_steps',
                    'technician',
                    'recommendation',
                    'repair_status',
                    'replaced_parts_text',
                    'photo_files',
                    'photo_source',
                    'photo_url',
                    'video_url',
                    'source_snapshot',
                    'review_snapshot',
                    'review_issues',
                    'is_canonical'
                ],
                maintenance_repair_parts: [
                    'repair_record_id',
                    'position',
                    'item_id',
                    'part_name',
                    'part_code',
                    'quantity',
                    'replaced_detail'
                ]
            };
            const columnResult = await client.query(
                'SELECT table_name, column_name FROM information_schema.columns ' +
                    "WHERE table_schema = 'erpmro'"
            );
            const availableColumns = new Set(
                columnResult.rows.map((row) => `${row.table_name}.${row.column_name}`)
            );
            const missingColumns = Object.entries(requiredColumns).flatMap(([table, columns]) =>
                columns
                    .filter((column) => !availableColumns.has(`${table}.${column}`))
                    .map((column) => `${table}.${column}`)
            );
            if (missingColumns.length)
                throw new Error(
                    `ERPMRO schema is incomplete; initialize a new database with sql/erpmro/schema.sql first. Missing: ${missingColumns.join(', ')}`
                );

            const machineIds = new Set(
                (await client.query('SELECT id FROM erpmro.assets_machines')).rows.map((row) =>
                    Number(row.id)
                )
            );
            const missingMachineIds = [
                ...new Set(
                    repairs
                        .map((record) => Number(record.machine_id))
                        .filter((id) => !machineIds.has(id))
                )
            ];
            if (missingMachineIds.length)
                throw new Error(
                    `Repair rows refer to missing machine IDs: ${missingMachineIds.join(', ')}`
                );

            const currentRows = await client.query(
                'SELECT count(*)::int AS total, count(*) FILTER (WHERE source_reference IS NOT NULL)::int AS imported ' +
                    'FROM erpmro.maintenance_repair_records'
            );
            console.log(
                JSON.stringify(
                    {
                        target: `${targetUrl.hostname}:${targetUrl.port}/${targetDatabase}`,
                        serverAddress: target.rows[0].server_address,
                        dryRun: !apply,
                        reviewRows: reviews.length,
                        canonicalRepairs: repairs.length,
                        unresolvedRows: reviews.filter((record) => record.issues?.length).length,
                        photos: reviews.reduce(
                            (total, record) => total + (record.photo_files?.length || 0),
                            0
                        ),
                        currentRepairRows: currentRows.rows[0].total,
                        currentImportedRows: currentRows.rows[0].imported
                    },
                    null,
                    2
                )
            );
            if (!apply) {
                console.log(
                    'No database changes made. Pass --apply to import repair history into the existing schema.'
                );
            } else {
                await client.query('BEGIN');
                try {
                    const tableState = await client.query(
                        'SELECT id, source_reference FROM erpmro.maintenance_repair_records'
                    );
                    const idsByReference = new Map(
                        tableState.rows.map((row) => [row.source_reference, Number(row.id)])
                    );
                    const ownerById = new Map(
                        tableState.rows.map((row) => [Number(row.id), row.source_reference])
                    );

                    for (const review of reviews) {
                        const reference = review.source_reference;
                        const repair = repairsByReference.get(reference) || null;
                        const [gidText, sourceRowText] = String(reference).split(':');
                        const importedId = repair?.id == null ? null : Number(repair.id);
                        const owner = importedId == null ? null : ownerById.get(importedId);
                        if (owner && owner !== reference)
                            throw new Error(
                                `Repair ID ${importedId} is already used by source ${owner}.`
                            );
                        const values = [
                            importedId,
                            repair?.machine_id ?? null,
                            reference,
                            Number(gidText) || null,
                            Number(review.source_row ?? sourceRowText) || null,
                            repair?.source_no || review.source_no || null,
                            repair?.source_workshop || review.workshop || null,
                            repair?.source_machine_code || review.machine_code || null,
                            review.machine_name || null,
                            repair?.incident_date || null,
                            review.incident_date_raw || null,
                            repair?.incident_type || review.incident_type || null,
                            repair?.position || null,
                            repair?.symptom || review.symptom || null,
                            repair?.breakdown_at || null,
                            repair?.finished_at || null,
                            repair?.downtime_minutes ?? null,
                            repair?.root_cause || null,
                            repair?.repair_steps || null,
                            repair?.technician || null,
                            repair?.recommendation || null,
                            repair?.repair_status || null,
                            repair?.replaced_parts_text || '',
                            JSON.stringify(review.photo_files || repair?.photo_files || []),
                            review.photo_source || repair?.photo_source || null,
                            repair?.photo_url || null,
                            repair?.video_url || null,
                            JSON.stringify(repair?.source_snapshot || null),
                            JSON.stringify(review.source_snapshot || null),
                            JSON.stringify(review.issues || []),
                            Boolean(repair),
                            repair?.created_at || now,
                            repair?.updated_at || repair?.created_at || now
                        ];
                        const inserted = await client.query(
                            'INSERT INTO erpmro.maintenance_repair_records ' +
                                '(id,machine_id,source,source_reference,source_gid,source_row,source_no,' +
                                'source_workshop,source_machine_code,machine_name_snapshot,incident_date,' +
                                'incident_date_raw,incident_type,position,symptom,breakdown_at,finished_at,' +
                                'downtime_minutes,root_cause,repair_steps,technician,recommendation,repair_status,' +
                                'replaced_parts_text,photo_files,photo_source,photo_url,video_url,source_snapshot,' +
                                'review_snapshot,review_issues,is_canonical,created_at,updated_at) ' +
                                "VALUES (COALESCE($1::bigint,nextval(pg_get_serial_sequence('erpmro.maintenance_repair_records','id'))),$2,'sheet_import',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24::jsonb,$25,$26,$27,$28::jsonb,$29::jsonb,$30::jsonb,$31,$32::timestamptz,$33::timestamptz) " +
                                'ON CONFLICT (source_reference) DO NOTHING RETURNING id',
                            values
                        );
                        const id = inserted.rowCount
                            ? Number(inserted.rows[0].id)
                            : idsByReference.get(reference);
                        if (inserted.rowCount) {
                            idsByReference.set(reference, id);
                            ownerById.set(id, reference);
                            for (const [position, part] of (repair?.parts || []).entries()) {
                                await client.query(
                                    'INSERT INTO erpmro.maintenance_repair_parts ' +
                                        '(repair_record_id,position,part_name,part_code,quantity,replaced_detail) ' +
                                        'VALUES ($1,$2,$3,$4,$5,$6)',
                                    [
                                        id,
                                        position,
                                        part.part_name || null,
                                        part.part_code || null,
                                        part.quantity == null ? null : Number(part.quantity),
                                        part.replaced_detail || ''
                                    ]
                                );
                            }
                        }
                    }

                    await client.query(
                        "SELECT setval(pg_get_serial_sequence('erpmro.maintenance_repair_records','id'), " +
                            'GREATEST(COALESCE((SELECT max(id) FROM erpmro.maintenance_repair_records),1),1), TRUE)'
                    );
                    await client.query('COMMIT');
                } catch (error) {
                    await client.query('ROLLBACK');
                    throw error;
                }
                console.log(
                    'Repair history imported into local staging. JSON source files were kept unchanged.'
                );
            }
        } finally {
            client.release();
        }
    } finally {
        await pool.end();
    }
}

main().catch((error) => {
    console.error(error.message || error);
    process.exitCode = 1;
});
