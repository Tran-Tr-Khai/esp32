import { query, withTransaction } from '../../utils/postgres.js';
export async function getByEntity(id, entityType) {
    const result = await query('SELECT * FROM materials.system_files WHERE entity_id=$1 AND entity_type=$2 ORDER BY created_at DESC,id DESC LIMIT 1', [id, entityType]);
    return result.rows[0] || null;
}
export async function create(data) {
    return withTransaction(async (client) => {
        const table = data.entityType === 'machine' ? 'machines' : data.entityType === 'material' ? 'materials' : null;
        if (!table) throw new Error('Invalid image entity.');
        const entity = await client.query(`SELECT id FROM materials.${table} WHERE id=$1 FOR UPDATE`, [data.entityId]);
        if (!entity.rowCount) throw new Error('Image entity not found.');
        const previous = await client.query('DELETE FROM materials.system_files WHERE entity_id=$1 AND entity_type=$2 RETURNING *', [data.entityId,data.entityType]);
        const result = await client.query(`
            INSERT INTO materials.system_files (entity_type,entity_id,file_name,file_size,mime_type,bucket_name,object_key)
            VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *
        `, [data.entityType,data.entityId,data.fileName,data.fileSize || null,data.mimeType || null,data.bucketName || null,data.objectKey]);
        return { ...result.rows[0], replaced_images: previous.rows };
    });
}
export async function deleteByEntity(id, entityType) {
    return (await query('DELETE FROM materials.system_files WHERE entity_id=$1 AND entity_type=$2 RETURNING *', [id, entityType])).rows;
}
