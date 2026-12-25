import { query, withTransaction } from '../../utils/postgres.js';

const asNumber = (value) => (value == null ? null : Number(value));
const jsonArray = (value) => (Array.isArray(value) ? value : []);
const asIsoDate = (value) => {
    if (value instanceof Date) {
        const year = value.getFullYear();
        const month = String(value.getMonth() + 1).padStart(2, '0');
        const day = String(value.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }
    return value == null ? null : String(value).slice(0, 10);
};
const asLocalDateTime = (value) => {
    if (value == null) return null;
    if (value instanceof Date)
        return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 16);
    const text = String(value).trim();
    return text ? text.replace(' ', 'T').slice(0, 16) : null;
};

function mapRepair(row) {
    if (!row) return null;
    const mapped = {
        ...row,
        id: asNumber(row.id),
        machine_id: asNumber(row.machine_id),
        source_row: asNumber(row.source_row),
        incident_date: asIsoDate(row.incident_date),
        breakdown_at: asLocalDateTime(row.breakdown_at),
        finished_at: asLocalDateTime(row.finished_at),
        downtime_minutes: asNumber(row.downtime_minutes),
        photo_files: jsonArray(row.photo_files),
        issues: jsonArray(row.review_issues)
    };
    delete mapped.review_issues;
    if (mapped.photo_files.length && !mapped.photo_url)
        mapped.photo_url = `/maintenance/repairs/${mapped.id}/photos`;
    return mapped;
}

async function attachParts(rows, executor = { query }) {
    if (!rows.length) return [];
    const ids = rows.map((row) => row.id);
    const result = await executor.query(
        'SELECT repair_record_id, item_id, part_name, part_code, quantity, replaced_detail ' +
            'FROM erpmro.maintenance_repair_parts WHERE repair_record_id = ANY($1::bigint[]) ' +
            'ORDER BY repair_record_id, position',
        [ids]
    );
    const byRepair = new Map();
    for (const part of result.rows) {
        const key = Number(part.repair_record_id);
        const list = byRepair.get(key) || [];
        list.push({
            ...part,
            item_id: asNumber(part.item_id),
            quantity: asNumber(part.quantity)
        });
        byRepair.set(key, list);
    }
    return rows.map((row) => ({ ...row, parts: byRepair.get(row.id) || [] }));
}

export async function getRepairRecords({ machineId = null } = {}) {
    const values = [];
    const machineFilter = machineId == null ? '' : 'AND machine_id=$1';
    if (machineId != null) values.push(machineId);
    const { rows } = await query(
        'SELECT * FROM erpmro.maintenance_repair_records ' +
            `WHERE is_canonical=TRUE ${machineFilter} ORDER BY incident_date DESC NULLS LAST, id DESC`,
        values
    );
    return attachParts(rows.map(mapRepair));
}

export async function getRepairHistoryRows() {
    const { rows } = await query(`
        SELECT id, machine_id, source_row, source_no, source_reference IS NULL AS manual,
               source_machine_code AS machine_code, machine_name_snapshot AS machine_name,
               source_workshop AS workshop, incident_date, incident_date_raw,
               incident_type, symptom, review_issues, photo_files
        FROM erpmro.maintenance_repair_records
        WHERE source_reference IS NOT NULL OR (source = 'manual' AND is_canonical)
        ORDER BY source_row DESC NULLS LAST, id DESC`);
    return rows.map(mapRepair);
}

export async function getRepairImportRows() {
    const { rows } = await query(
        'SELECT * FROM erpmro.maintenance_repair_records ' +
            'WHERE source_reference IS NOT NULL ' +
            'ORDER BY source_row DESC NULLS LAST, id DESC'
    );
    return rows.map((row) => ({
        ...mapRepair(row),
        machine_code: row.source_machine_code,
        machine_name: row.machine_name_snapshot,
        workshop: row.source_workshop,
        source_no: row.source_no,
        source_row: asNumber(row.source_row),
        incident_date: asIsoDate(row.incident_date),
        incident_date_raw: row.incident_date_raw,
        source_snapshot: row.review_snapshot,
        issues: jsonArray(row.review_issues)
    }));
}

export async function findRepairImportRow(sourceRow) {
    const { rows } = await query(
        'SELECT * FROM erpmro.maintenance_repair_records ' +
            'WHERE source_row=$1 AND source_reference IS NOT NULL ' +
            'ORDER BY id LIMIT 1',
        [sourceRow]
    );
    const row = rows[0];
    return row
        ? {
              ...mapRepair(row),
              machine_code: row.source_machine_code,
              machine_name: row.machine_name_snapshot,
              workshop: row.source_workshop,
              issues: jsonArray(row.review_issues)
          }
        : null;
}

export async function findRepairRecord(id) {
    const { rows } = await query('SELECT * FROM erpmro.maintenance_repair_records WHERE id=$1', [
        id
    ]);
    const attached = await attachParts(rows.map(mapRepair));
    return attached[0] || null;
}

async function replaceRepairParts(client, repairId, parts) {
    await client.query('DELETE FROM erpmro.maintenance_repair_parts WHERE repair_record_id=$1', [
        repairId
    ]);
    for (const [position, part] of (Array.isArray(parts) ? parts : []).entries()) {
        await client.query(
            'INSERT INTO erpmro.maintenance_repair_parts ' +
                '(repair_record_id,position,item_id,part_name,part_code,quantity,replaced_detail) ' +
                'VALUES ($1,$2,$3,$4,$5,$6,$7)',
            [
                repairId,
                position,
                part.item_id || null,
                part.part_name || null,
                part.part_code || null,
                part.quantity == null ? null : Number(part.quantity),
                part.replaced_detail || ''
            ]
        );
    }
}

export async function saveRepairImportState({ reviewRows = [], repairs = [], photoUpdates = [] }) {
    if (!reviewRows.length && !repairs.length && !photoUpdates.length) return;
    return withTransaction(async (client) => {
        for (const row of photoUpdates) {
            await client.query(
                'UPDATE erpmro.maintenance_repair_records SET photo_files=$2::jsonb, photo_source=$3, ' +
                    "photo_url=CASE WHEN is_canonical THEN '/maintenance/repairs/' || id || '/photos' ELSE photo_url END, " +
                    'updated_at=now() WHERE source_reference=$1 AND (photo_files IS DISTINCT FROM $2::jsonb OR photo_source IS DISTINCT FROM $3)',
                [row.source_reference, JSON.stringify(row.photo_files), row.photo_source]
            );
        }
        const idByReference = new Map();
        for (const row of reviewRows) {
            const [sourceGid, sourceRow] = String(row.source_reference || '').split(':');
            const values = [
                row.source_reference,
                Number(sourceGid) || null,
                Number(row.source_row ?? sourceRow) || null,
                row.source_no || null,
                row.workshop || null,
                row.machine_code || null,
                row.machine_name || null,
                row.incident_date_raw || null,
                row.incident_type || null,
                row.symptom || null,
                JSON.stringify(row.photo_files || []),
                row.photo_source || null,
                JSON.stringify(row.source_snapshot || null),
                JSON.stringify(row.issues || [])
            ];
            const result = await client.query(
                'INSERT INTO erpmro.maintenance_repair_records ' +
                    '(source,source_reference,source_gid,source_row,source_no,source_workshop,' +
                    'source_machine_code,machine_name_snapshot,incident_date_raw,incident_type,' +
                    'symptom,photo_files,photo_source,review_snapshot,review_issues) ' +
                    "VALUES ('sheet_import',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13::jsonb,$14::jsonb) " +
                    'ON CONFLICT (source_reference) DO UPDATE SET ' +
                    'source_gid=EXCLUDED.source_gid,source_row=EXCLUDED.source_row,source_no=EXCLUDED.source_no,' +
                    'source_workshop=EXCLUDED.source_workshop,source_machine_code=EXCLUDED.source_machine_code,' +
                    'machine_name_snapshot=EXCLUDED.machine_name_snapshot,incident_date_raw=EXCLUDED.incident_date_raw,' +
                    'incident_type=EXCLUDED.incident_type,symptom=EXCLUDED.symptom,photo_files=EXCLUDED.photo_files,' +
                    'photo_source=EXCLUDED.photo_source,review_snapshot=EXCLUDED.review_snapshot,' +
                    'review_issues=EXCLUDED.review_issues,updated_at=now() RETURNING id',
                values
            );
            idByReference.set(row.source_reference, Number(result.rows[0].id));
        }

        for (const record of repairs) {
            if (!record.source_reference) continue;
            let id = idByReference.get(record.source_reference);
            if (!id) {
                const existing = await client.query(
                    'SELECT id FROM erpmro.maintenance_repair_records WHERE source_reference=$1 FOR UPDATE',
                    [record.source_reference]
                );
                id = Number(existing.rows[0]?.id);
            }
            const fields = [
                record.machine_id,
                record.source_no || null,
                record.source_workshop || null,
                record.source_machine_code || null,
                record.incident_date || null,
                record.incident_type || null,
                record.position || null,
                record.symptom || null,
                record.breakdown_at || null,
                record.finished_at || null,
                record.downtime_minutes ?? null,
                record.root_cause || null,
                record.repair_steps || null,
                record.technician || null,
                record.recommendation || null,
                record.repair_status || null,
                record.replaced_parts_text || null,
                record.photo_url || null,
                record.video_url || null,
                JSON.stringify(record.source_snapshot || null)
            ];
            let result;
            if (id) {
                result = await client.query(
                    'UPDATE erpmro.maintenance_repair_records SET machine_id=$2,source_no=$3,' +
                        'source_workshop=$4,source_machine_code=$5,incident_date=$6,incident_type=$7,' +
                        'position=$8,symptom=$9,breakdown_at=$10,finished_at=$11,downtime_minutes=$12,' +
                        'root_cause=$13,repair_steps=$14,technician=$15,recommendation=$16,repair_status=$17,' +
                        'replaced_parts_text=$18,photo_url=$19,video_url=$20,source_snapshot=$21::jsonb,' +
                        'is_canonical=TRUE,updated_at=COALESCE($22,now()) WHERE id=$1 RETURNING id',
                    [id, ...fields, record.updated_at || null]
                );
            } else {
                result = await client.query(
                    'INSERT INTO erpmro.maintenance_repair_records ' +
                        '(source,source_reference,machine_id,source_gid,source_row,source_no,source_workshop,' +
                        'source_machine_code,incident_date,incident_date_raw,incident_type,position,symptom,' +
                        'breakdown_at,finished_at,downtime_minutes,root_cause,repair_steps,technician,' +
                        'recommendation,repair_status,replaced_parts_text,photo_files,photo_source,photo_url,' +
                        'video_url,source_snapshot,review_snapshot,review_issues,is_canonical,created_at,updated_at) ' +
                        "VALUES ('sheet_import',$1,$2,$3,$4,$5,$6,$7,$8,NULL,$9,$10,$11,$12,$13,$14,$15,$16,$17," +
                        "$18,$19,'[]'::jsonb,NULL,$20,$21,$23::jsonb,NULL,'[]'::jsonb,TRUE,now(),now()) RETURNING id",
                    [
                        record.source_reference,
                        ...fields.slice(0, 1),
                        Number(String(record.source_reference).split(':')[0]) || null,
                        Number(String(record.source_reference).split(':')[1]) || null,
                        ...fields.slice(1)
                    ]
                );
                id = Number(result.rows[0].id);
            }
            if (record.partsChanged) await replaceRepairParts(client, id, record.parts);
            idByReference.set(record.source_reference, id);
        }

        return { savedReviews: reviewRows.length, savedRepairs: repairs.length };
    });
}

export async function createManualRepairRecord(record) {
    return withTransaction(async (client) => {
        const { rows } = await client.query(
            'INSERT INTO erpmro.maintenance_repair_records ' +
                '(machine_id,source,incident_date,incident_date_raw,incident_type,position,symptom,' +
                'breakdown_at,finished_at,downtime_minutes,root_cause,repair_steps,technician,' +
                'recommendation,repair_status,photo_url,video_url,is_canonical,created_at,updated_at) ' +
                "VALUES ($1,'manual',$2,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,TRUE,now(),now()) " +
                'RETURNING *',
            [
                record.machine_id,
                record.incident_date,
                record.incident_type,
                record.position,
                record.symptom,
                record.breakdown_at,
                record.finished_at,
                record.downtime_minutes,
                record.root_cause,
                record.repair_steps,
                record.technician,
                record.recommendation,
                record.repair_status,
                record.photo_url,
                record.video_url
            ]
        );
        const repair = mapRepair(rows[0]);
        await replaceRepairParts(client, repair.id, record.parts);
        return { ...repair, parts: record.parts || [] };
    });
}
