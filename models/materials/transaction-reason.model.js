import { getConnection, sql } from '../../db.js';
export async function getByCode(code, request = null) {
    const result = await (request ? request() : (await getConnection()).request())
        .input('code', sql.NVarChar(50), code)
        .query('SELECT * FROM materials.transaction_reasons WHERE code=@code AND is_active=1');
    return result.recordset[0] || null;
}
