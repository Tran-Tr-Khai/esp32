import { sql } from '../../db.js';
export async function create(request, data) {
    await request()
        .input('userId', sql.Int, data.userId)
        .input('action', sql.NVarChar(50), data.action)
        .input('entityType', sql.NVarChar(50), data.entityType)
        .input('entityId', sql.BigInt, data.entityId)
        .input('oldValues', sql.NVarChar(sql.MAX), data.oldValues || null)
        .input('newValues', sql.NVarChar(sql.MAX), data.newValues || null)
        .input('ipAddress', sql.NVarChar(45), data.ipAddress || null)
        .query(
            `INSERT INTO materials.audit_logs (user_id,action,entity_type,entity_id,old_values,new_values,ip_address) VALUES (@userId,@action,@entityType,@entityId,@oldValues,@newValues,@ipAddress)`
        );
}
