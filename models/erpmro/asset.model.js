import { query, withTransaction } from '../../utils/postgres.js';
import { createDomainError } from '../../services/erpmro/domain-error.js';

const integerFields = ['id', 'site_id', 'team_id', 'location_id', 'parent_id'];

function normalizeRows(rows) {
    return rows.map((row) => {
        const normalized = { ...row };
        for (const field of integerFields) {
            if (normalized[field] != null) normalized[field] = Number(normalized[field]);
        }
        return normalized;
    });
}

export async function getAssetCatalog() {
    const [sites, locations, teams, machines] = await Promise.all([
        query(
            'SELECT id, code, name, is_active, created_at ' + 'FROM erpmro.assets_sites ORDER BY id'
        ),
        query(
            'SELECT id, site_id, parent_id, code, name, location_type, created_at ' +
                'FROM erpmro.assets_locations ORDER BY site_id, id'
        ),
        query(
            'SELECT id, code, name, is_active, created_at ' + 'FROM erpmro.assets_teams ORDER BY id'
        ),
        query(
            'SELECT id, site_id, team_id, location_id, code, name, group_code, ' +
                'machine_type, function_description, dimensions, model, manufacturer, ' +
                'is_mro_required, retired_at, source, source_reference, source_workshop, ' +
                'team_override, image_filename, created_at, updated_at ' +
                'FROM erpmro.assets_machines ORDER BY code'
        )
    ]);
    return {
        assets_sites: normalizeRows(sites.rows),
        assets_locations: normalizeRows(locations.rows),
        assets_teams: normalizeRows(teams.rows),
        assets_machines: normalizeRows(machines.rows)
    };
}

export async function getAssetMachineById(id) {
    const { rows } = await query(
        'SELECT id, site_id, team_id, location_id, code, name, group_code, ' +
            'machine_type, function_description, dimensions, model, manufacturer, ' +
            'is_mro_required, retired_at, source, source_reference, source_workshop, ' +
            'team_override, image_filename, created_at, updated_at ' +
            'FROM erpmro.assets_machines WHERE id = $1',
        [id]
    );
    return normalizeRows(rows)[0] || null;
}

export async function insertAssetMachine(machine) {
    const { rows } = await query(
        'INSERT INTO erpmro.assets_machines ' +
            '(site_id, team_id, location_id, code, name, group_code, machine_type, ' +
            'function_description, dimensions, model, manufacturer, is_mro_required, ' +
            'retired_at, source, source_reference, source_workshop, team_override, ' +
            'image_filename, updated_at) ' +
            'VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,TRUE,NULL,$12,$13,$14,$15,$16,now()) ' +
            'RETURNING *',
        [
            machine.site_id,
            machine.team_id,
            machine.location_id,
            machine.code,
            machine.name,
            machine.group_code,
            machine.machine_type,
            machine.function_description,
            machine.dimensions,
            machine.model,
            machine.manufacturer,
            machine.source || 'manual',
            machine.source_reference,
            machine.source_workshop,
            Boolean(machine.team_override),
            machine.image_filename
        ]
    );
    return normalizeRows(rows)[0];
}

export async function updateAssetMachine(id, machine) {
    const { rows } = await query(
        'UPDATE erpmro.assets_machines SET site_id=$2, team_id=$3, location_id=$4, ' +
            'name=$5, group_code=$6, machine_type=$7, function_description=$8, ' +
            'dimensions=$9, model=$10, manufacturer=$11, ' +
            'team_override=CASE WHEN team_id IS DISTINCT FROM $3 THEN TRUE ELSE team_override END, ' +
            'source=CASE WHEN ROW(site_id,location_id,name,group_code,machine_type,function_description,dimensions,model,manufacturer) ' +
            "IS DISTINCT FROM ROW($2,$4,$5,$6,$7,$8,$9,$10,$11) THEN 'manual_override' ELSE source END, " +
            'updated_at=CASE WHEN ROW(site_id,team_id,location_id,name,group_code,machine_type,' +
            'function_description,dimensions,model,manufacturer) IS DISTINCT FROM ' +
            'ROW($2,$3,$4,$5,$6,$7,$8,$9,$10,$11) THEN now() ELSE updated_at END ' +
            'WHERE id=$1 RETURNING *',
        [
            id,
            machine.site_id,
            machine.team_id,
            machine.location_id,
            machine.name,
            machine.group_code,
            machine.machine_type,
            machine.function_description,
            machine.dimensions,
            machine.model,
            machine.manufacturer
        ]
    );
    return normalizeRows(rows)[0] || null;
}

export async function setAssetMachineImage(id, filename) {
    const { rows } = await query(
        'UPDATE erpmro.assets_machines SET image_filename=$2, ' +
            'updated_at=CASE WHEN image_filename IS DISTINCT FROM $2 THEN now() ELSE updated_at END ' +
            'WHERE id=$1 RETURNING *',
        [id, filename]
    );
    return normalizeRows(rows)[0] || null;
}

export async function upsertSheetMachines(rowsToImport, locations) {
    const locationByWorkshop = new Map(
        locations.map((location) => [`${location.site_id}:${location.code}`, location.id])
    );
    return withTransaction(async (client) => {
        const teamResult = await client.query(
            "SELECT id FROM erpmro.assets_teams WHERE code='MACHINE' AND is_active=TRUE"
        );
        const machineTeamId = teamResult.rows[0]?.id;
        if (!machineTeamId) throw new Error('Active MACHINE team is missing');
        let created = 0;
        let updated = 0;
        for (const row of rowsToImport) {
            if (row.issue || row.action === 'unchanged') continue;
            const locationId = locationByWorkshop.get(`1:${row.workshop}`);
            if (!locationId) throw new Error(`Missing workshop location ${row.workshop}`);
            const priorResult = await client.query(
                'SELECT id, source FROM erpmro.assets_machines WHERE code=$1 FOR UPDATE',
                [row.code]
            );
            const prior = priorResult.rows[0];
            if (
                Boolean(prior) !== (row.action === 'update') ||
                (prior && !['sheet_import', 'repair_history'].includes(prior.source))
            )
                throw createDomainError('Thiết bị vừa thay đổi. Hãy xem trước lại.', 409);
            const values = [
                1,
                locationId,
                row.code,
                row.name,
                row.manufacturer || null,
                row.model || null,
                row.machineType || null,
                row.functionDescription || null,
                row.dimensions || null,
                row.code.split('-')[1] || null,
                row.gid == null ? null : `${row.gid}:${row.sourceRow}`,
                row.workshop
            ];
            if (!prior) {
                await client.query(
                    'INSERT INTO erpmro.assets_machines ' +
                        '(site_id,team_id,location_id,code,name,manufacturer,model,machine_type,' +
                        'function_description,dimensions,group_code,is_mro_required,source,source_reference,' +
                        'source_workshop,updated_at) ' +
                        "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,TRUE,'sheet_import',$12,$13,now())",
                    [
                        values[0],
                        machineTeamId,
                        values[1],
                        values[2],
                        values[3],
                        values[4],
                        values[5],
                        values[6],
                        values[7],
                        values[8],
                        values[9],
                        values[10],
                        values[11]
                    ]
                );
                created += 1;
            } else {
                await client.query(
                    'UPDATE erpmro.assets_machines SET site_id=$2, ' +
                        'team_id=CASE WHEN team_override THEN team_id ELSE $3 END, location_id=$4, ' +
                        'name=$5,manufacturer=COALESCE($6,manufacturer),model=COALESCE($7,model),' +
                        'machine_type=COALESCE($8,machine_type),function_description=COALESCE($9,function_description),' +
                        "dimensions=COALESCE($10,dimensions),group_code=$11,source='sheet_import'," +
                        'source_reference=$12,source_workshop=$13,updated_at=now() WHERE id=$1',
                    [
                        prior.id,
                        values[0],
                        machineTeamId,
                        values[1],
                        values[3],
                        values[4],
                        values[5],
                        values[6],
                        values[7],
                        values[8],
                        values[9],
                        values[10],
                        values[11]
                    ]
                );
                updated += 1;
            }
        }
        return { created, updated, imported: created + updated };
    });
}

export async function registerRepairHistoryMachines(machineDrafts, locations) {
    const locationByCode = new Map(
        locations
            .filter((location) => location.site_id === 1)
            .map((location) => [String(location.code).toUpperCase(), location.id])
    );
    return withTransaction(async (client) => {
        const teamResult = await client.query(
            "SELECT id FROM erpmro.assets_teams WHERE code='MACHINE' AND is_active=TRUE"
        );
        const machineTeamId = teamResult.rows[0]?.id;
        if (!machineTeamId) throw new Error('Active MACHINE team is missing');
        let created = 0;
        for (const draft of machineDrafts) {
            const code = String(draft.machine_code || '')
                .trim()
                .toUpperCase();
            const workshop = String(draft.workshop || '')
                .trim()
                .toUpperCase();
            const locationId = locationByCode.get(workshop);
            if (!code || !locationId) continue;
            const result = await client.query(
                'INSERT INTO erpmro.assets_machines ' +
                    '(site_id,team_id,location_id,code,name,group_code,is_mro_required,source,' +
                    'source_reference,source_workshop,team_override,updated_at) ' +
                    "VALUES (1,$1,$2,$3,$4,$5,TRUE,'repair_history',$6,$7,FALSE,now()) " +
                    'ON CONFLICT (code) DO NOTHING RETURNING id',
                [
                    machineTeamId,
                    locationId,
                    code,
                    draft.machine_name,
                    code.split('-')[1] || null,
                    draft.source_reference,
                    workshop
                ]
            );
            if (result.rowCount) created += 1;
        }
        return { created };
    });
}
