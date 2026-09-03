import { sql } from '../../db.js';
export async function create(request, data) {
    await request()
        .input('materialId', sql.Int, data.materialId)
        .input('type', sql.NVarChar(20), data.transactionType)
        .input('quantity', sql.Decimal(18, 2), data.quantity)
        .input('unitPrice', sql.Decimal(18, 2), data.unitPrice ?? null)
        .input('machineId', sql.Int, data.machineId || null)
        .input('reasonId', sql.Int, data.reasonId)
        .input('referenceType', sql.NVarChar(30), data.referenceType || null)
        .input('referenceId', sql.BigInt, data.referenceId || null)
        .input('notes', sql.NVarChar(sql.MAX), data.notes || null)
        .input('createdBy', sql.Int, data.createdBy)
        .query(
            `INSERT INTO materials.inventory_transactions (material_id,transaction_type,quantity,unit_price,machine_id,reason_id,reference_type,reference_id,notes,created_by) VALUES (@materialId,@type,@quantity,@unitPrice,@machineId,@reasonId,@referenceType,@referenceId,@notes,@createdBy)`
        );
}
