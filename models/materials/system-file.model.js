import { getConnection, sql } from '../../db.js';
export async function getByEntity(id, entityType) {
    const result = await (await getConnection())
        .request()
        .input('id', sql.Int, id)
        .input('entityType', sql.NVarChar(50), entityType)
        .query(
            'SELECT TOP 1 * FROM materials.system_files WHERE entity_id=@id AND entity_type=@entityType ORDER BY created_at DESC'
        );
    return result.recordset[0] || null;
}
export async function create(data) {
    const result = await (
        await getConnection()
    )
        .request()
        .input('entityId', sql.Int, data.entityId)
        .input('entityType', sql.NVarChar(50), data.entityType)
        .input('fileName', sql.NVarChar(300), data.fileName)
        .input('fileSize', sql.BigInt, data.fileSize || null)
        .input('mimeType', sql.NVarChar(100), data.mimeType || null)
        .input('bucketName', sql.NVarChar(100), data.bucketName || null)
        .input('objectKey', sql.NVarChar(500), data.objectKey)
        .query(
            `INSERT INTO materials.system_files (entity_type,entity_id,file_name,file_size,mime_type,bucket_name,object_key) OUTPUT INSERTED.* VALUES (@entityType,@entityId,@fileName,@fileSize,@mimeType,@bucketName,@objectKey)`
        );
    return result.recordset[0];
}
export async function deleteByEntity(id, entityType) {
    const result = await (await getConnection())
        .request()
        .input('id', sql.Int, id)
        .input('entityType', sql.NVarChar(50), entityType)
        .query(
            'DELETE FROM materials.system_files OUTPUT DELETED.* WHERE entity_id=@id AND entity_type=@entityType'
        );
    return result.recordset;
}
