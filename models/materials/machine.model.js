import { query } from '../../utils/postgres.js';

const details = `
    SELECT m.*, f.object_key, f.file_name,
        COALESCE((SELECT json_agg(json_build_object('id', t.id, 'name', t.name) ORDER BY t.name)
            FROM materials.machine_teams mt JOIN materials.teams t ON t.id=mt.team_id
            WHERE mt.machine_id=m.id), '[]'::json)::text AS responsible_teams_json
    FROM materials.machines m
    LEFT JOIN LATERAL (SELECT object_key, file_name FROM materials.system_files
        WHERE entity_type='machine' AND entity_id=m.id ORDER BY created_at DESC, id DESC LIMIT 1) f ON true
`;

export async function getByWorkshop(workshopId, { teamId = null, keyword = '' } = {}) {
    const result = await query(`
        SELECT machines.*, (SELECT COUNT(*)::int FROM materials.machine_items mi
            WHERE mi.machine_id=machines.id AND mi.status='Installed' AND mi.removed_at IS NULL) AS material_count
        FROM (${details}) machines
        WHERE workshop_id=$1 AND ($2::int IS NULL OR EXISTS
            (SELECT 1 FROM materials.machine_teams mt WHERE mt.machine_id=machines.id AND mt.team_id=$2))
            AND ($3='' OR name ILIKE '%' || $3 || '%' OR COALESCE(model,'') ILIKE '%' || $3 || '%'
                OR COALESCE(manufacturer,'') ILIKE '%' || $3 || '%')
        ORDER BY name
    `, [workshopId, teamId, keyword]);
    return result.rows;
}

export async function search({ keyword = '', teamId = null, workshopId = null, limit = 8 }) {
    const result = await query(`
        SELECT id, name, model, manufacturer, status, storage_location FROM materials.machines m
        WHERE ($1::int IS NULL OR EXISTS (SELECT 1 FROM materials.machine_teams mt WHERE mt.machine_id=m.id AND mt.team_id=$1))
          AND ($2::int IS NULL OR workshop_id=$2)
          AND ($3='' OR name ILIKE '%' || $3 || '%' OR COALESCE(model,'') ILIKE '%' || $3 || '%'
              OR COALESCE(manufacturer,'') ILIKE '%' || $3 || '%')
        ORDER BY name, model, manufacturer LIMIT $4
    `, [teamId, workshopId, keyword, Math.min(Math.max(Number.parseInt(limit, 10) || 8, 1), 30)]);
    return result.rows;
}

export async function getById(id) {
    const result = await query(`
        SELECT machines.*, w.name AS workshop_name FROM (${details}) machines
        JOIN materials.workshops w ON w.id=machines.workshop_id WHERE machines.id=$1
    `, [id]);
    return result.rows[0] || null;
}

export async function create(data, client) {
    const result = await client.query(`
        INSERT INTO materials.machines (workshop_id,code,name,model,manufacturer,storage_location,description,specifications,status)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *
    `, [data.workshopId,data.code,data.name,data.model || null,data.manufacturer || null,
        data.storageLocation || null,data.description || null,data.specifications || null,data.status || 'Active']);
    return result.rows[0];
}

export async function replaceTeams(machineId, teamIds, client) {
    await client.query('DELETE FROM materials.machine_teams WHERE machine_id=$1', [machineId]);
    await client.query('INSERT INTO materials.machine_teams (machine_id,team_id) SELECT $1, unnest($2::int[])', [machineId, teamIds]);
}

export async function update(id, data, client) {
    const result = await client.query(`
        UPDATE materials.machines SET code=$2,name=$3,model=$4,manufacturer=$5,storage_location=$6,
          description=$7,specifications=$8,status=$9,updated_at=timezone('UTC',now()) WHERE id=$1 RETURNING *
    `, [id,data.code,data.name,data.model || null,data.manufacturer || null,data.storageLocation || null,
        data.description || null,data.specifications || null,data.status || 'Active']);
    return result.rows[0] || null;
}
