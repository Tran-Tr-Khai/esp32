import { getConnection, sql } from '../../db.js';

export async function getById(id, request = null) {
    const result = await (request ? request() : (await getConnection()).request())
        .input('id', sql.Int, id)
        .query('SELECT * FROM materials.materials WHERE id = @id');
    return result.recordset[0] || null;
}
export async function find(data, request = null) {
    const result = await (request ? request() : (await getConnection()).request())
        .input('name', sql.NVarChar(200), data.name)
        .input('englishName', sql.NVarChar(200), data.englishName || null)
        .input('expiryDate', sql.Date, data.expiryDate || null)
        .input('model', sql.NVarChar(150), data.model || null)
        .input('supplier', sql.NVarChar(150), data.supplier || null)
        .query(
            `SELECT TOP 1 * FROM materials.materials WHERE name=@name AND ISNULL(model,'')=ISNULL(@model,'') AND ISNULL(supplier,'')=ISNULL(@supplier,'') ORDER BY id`
        );
    return result.recordset[0] || null;
}
export async function create(data, request = null) {
    const result = await (request ? request() : (await getConnection()).request())
        .input('code', sql.NVarChar(50), data.code)
        .input('name', sql.NVarChar(200), data.name)
        .input('englishName', sql.NVarChar(200), data.englishName || null)
        .input('expiryDate', sql.Date, data.expiryDate || null)
        .input('operatingLifeMonths', sql.Int, data.operatingLifeMonths ?? null)
        .input('model', sql.NVarChar(150), data.model || null)
        .input('supplier', sql.NVarChar(150), data.supplier || null)
        .input('minimumStock', sql.Int, data.minimumStock ?? 2)
        .input('remark', sql.NVarChar(sql.MAX), data.remark || null)
        .query(
            `INSERT INTO materials.materials (code, name, english_name, expiry_date, operating_life_months, model, supplier, minimum_stock, remark) OUTPUT INSERTED.* VALUES (@code,@name,@englishName,@expiryDate,@operatingLifeMonths,@model,@supplier,@minimumStock,@remark)`
        );
    return result.recordset[0];
}
export async function update(id, data, request = null) {
    const query = request ? request() : (await getConnection()).request();
    const result = await query
        .input('id', sql.Int, id)
        .input('code', sql.NVarChar(50), data.code ?? null)
        .input('name', sql.NVarChar(200), data.name)
        .input('englishName', sql.NVarChar(200), data.englishName || null)
        .input('expiryDate', sql.Date, data.expiryDate || null)
        .input('operatingLifeMonths', sql.Int, data.operatingLifeMonths ?? null)
        .input('model', sql.NVarChar(150), data.model || null)
        .input('supplier', sql.NVarChar(150), data.supplier || null)
        .input('minimumStock', sql.Int, data.minimumStock ?? 2)
        .input('remark', sql.NVarChar(sql.MAX), data.remark || null)
        .query(
            `UPDATE materials.materials SET code=COALESCE(@code, code), name=@name, english_name=@englishName, expiry_date=@expiryDate, operating_life_months=@operatingLifeMonths, model=@model, supplier=@supplier, minimum_stock=@minimumStock, remark=@remark, updated_at=GETDATE() OUTPUT INSERTED.* WHERE id=@id`
        );
    return result.recordset[0] || null;
}
