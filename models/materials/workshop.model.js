import { getConnection, sql } from '../../db.js';

export async function getAll() {
    const result = await (await getConnection()).request().query(`
        SELECT w.id, w.code, w.name, w.description, COUNT(m.id) AS machine_count
        FROM materials.workshops w
        LEFT JOIN materials.machines m ON m.workshop_id = w.id
        GROUP BY w.id, w.code, w.name, w.description ORDER BY w.id
    `);
    return result.recordset;
}

export async function getById(id) {
    const result = await (await getConnection())
        .request()
        .input('id', sql.Int, id)
        .query('SELECT id, code, name, description FROM materials.workshops WHERE id = @id');
    return result.recordset[0] || null;
}
