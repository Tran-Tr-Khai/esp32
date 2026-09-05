import { getConnection, sql } from '../../db.js';

export async function getByWorkshop(workshopId, { teamId = null, keyword = '' } = {}) {
    const result = await (await getConnection())
        .request()
        .input('teamId', sql.Int, teamId)
        .input('keyword', sql.NVarChar(200), keyword)
        .input('workshopId', sql.Int, workshopId).query(`
        SELECT m.*, f.object_key, f.file_name,
               teams.responsible_teams_json,
               (SELECT COUNT(*) FROM materials.machine_items mi WHERE mi.machine_id=m.id AND mi.removed_at IS NULL) AS material_count
        FROM materials.machines m
        OUTER APPLY (SELECT TOP 1 object_key, file_name FROM materials.system_files WHERE entity_type = 'machine' AND entity_id = m.id ORDER BY created_at DESC) f
        OUTER APPLY (SELECT (SELECT t.id, t.name FROM materials.machine_teams mt JOIN materials.teams t ON t.id=mt.team_id WHERE mt.machine_id=m.id ORDER BY t.name FOR JSON PATH) AS responsible_teams_json) teams
        WHERE m.workshop_id = @workshopId
          AND (@teamId IS NULL OR EXISTS (SELECT 1 FROM materials.machine_teams mt WHERE mt.machine_id=m.id AND mt.team_id=@teamId))
          AND (@keyword='' OR m.name LIKE '%' + @keyword + '%' OR ISNULL(m.model,'') LIKE '%' + @keyword + '%' OR ISNULL(m.manufacturer,'') LIKE '%' + @keyword + '%')
        ORDER BY m.name
    `);
    return result.recordset;
}

export async function search({ keyword = '', teamId = null, workshopId = null, limit = 8 }) {
    const result = await (
        await getConnection()
    )
        .request()
        .input('keyword', sql.NVarChar(200), keyword)
        .input('teamId', sql.Int, teamId)
        .input('workshopId', sql.Int, workshopId)
        .input('limit', sql.Int, Math.min(Math.max(Number.parseInt(limit, 10) || 8, 1), 30)).query(`
        SELECT TOP (@limit) id, name, model, manufacturer, status, storage_location
        FROM materials.machines
        WHERE (@teamId IS NULL OR EXISTS (SELECT 1 FROM materials.machine_teams mt WHERE mt.machine_id=materials.machines.id AND mt.team_id=@teamId)) AND (@workshopId IS NULL OR workshop_id = @workshopId)
          AND (@keyword = '' OR name LIKE '%' + @keyword + '%' OR ISNULL(model, '') LIKE '%' + @keyword + '%' OR ISNULL(manufacturer, '') LIKE '%' + @keyword + '%')
        ORDER BY name, model, manufacturer
    `);
    return result.recordset;
}

export async function getById(id) {
    const result = await (await getConnection()).request().input('id', sql.Int, id).query(`
        SELECT m.*, w.name AS workshop_name, f.object_key, f.file_name, teams.responsible_teams_json
        FROM materials.machines m JOIN materials.workshops w ON w.id = m.workshop_id
        OUTER APPLY (SELECT TOP 1 object_key, file_name FROM materials.system_files WHERE entity_type = 'machine' AND entity_id = m.id ORDER BY created_at DESC) f
        OUTER APPLY (SELECT (SELECT t.id, t.name FROM materials.machine_teams mt JOIN materials.teams t ON t.id=mt.team_id WHERE mt.machine_id=m.id ORDER BY t.name FOR JSON PATH) AS responsible_teams_json) teams
        WHERE m.id = @id
    `);
    return result.recordset[0] || null;
}

export async function create(data, request = null) {
    const query = request ? request() : (await getConnection()).request();
    const result = await query
        .input('workshopId', sql.Int, data.workshopId)
        .input('code', sql.NVarChar(50), data.code)
        .input('name', sql.NVarChar(200), data.name)
        .input('model', sql.NVarChar(150), data.model || null)
        .input('manufacturer', sql.NVarChar(150), data.manufacturer || null)
        .input('storageLocation', sql.NVarChar(150), data.storageLocation || null)
        .input('description', sql.NVarChar(sql.MAX), data.description || null)
        .input('specifications', sql.NVarChar(sql.MAX), data.specifications || null)
        .input('status', sql.NVarChar(50), data.status || 'Active').query(`
        INSERT INTO materials.machines (workshop_id, code, name, model, manufacturer, storage_location, description, specifications, status)
        OUTPUT INSERTED.* VALUES (@workshopId, @code, @name, @model, @manufacturer, @storageLocation, @description, @specifications, @status)
    `);
    return result.recordset[0];
}

export async function replaceTeams(machineId, teamIds, request = null) {
    const query = request ? request() : (await getConnection()).request();
    await query.input('machineId', sql.Int, machineId).query('DELETE FROM materials.machine_teams WHERE machine_id=@machineId');
    for (const teamId of teamIds) {
        const insert = request ? request() : (await getConnection()).request();
        await insert.input('machineId', sql.Int, machineId).input('teamId', sql.Int, teamId)
            .query('INSERT INTO materials.machine_teams (machine_id, team_id) VALUES (@machineId, @teamId)');
    }
}

export async function update(id, data, request = null) {
    const query = request ? request() : (await getConnection()).request();
    const result = await query
        .input('id', sql.Int, id)
        .input('code', sql.NVarChar(50), data.code)
        .input('name', sql.NVarChar(200), data.name)
        .input('model', sql.NVarChar(150), data.model || null)
        .input('manufacturer', sql.NVarChar(150), data.manufacturer || null)
        .input('storageLocation', sql.NVarChar(150), data.storageLocation || null)
        .input('description', sql.NVarChar(sql.MAX), data.description || null)
        .input('specifications', sql.NVarChar(sql.MAX), data.specifications || null)
        .input('status', sql.NVarChar(50), data.status || 'Active').query(`
        UPDATE materials.machines SET code=@code, name=@name, model=@model, manufacturer=@manufacturer, storage_location=@storageLocation, description=@description, specifications=@specifications, status=@status, updated_at=GETDATE() OUTPUT INSERTED.* WHERE id=@id
    `);
    return result.recordset[0] || null;
}
