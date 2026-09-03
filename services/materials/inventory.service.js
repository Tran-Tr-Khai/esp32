import { getConnection, sql } from '../../db.js';
import { withTransaction } from '../../models/materials/transaction.js';
import * as materialModel from '../../models/materials/material.model.js';
import * as reasonModel from '../../models/materials/transaction-reason.model.js';
import * as transactionModel from '../../models/materials/inventory-transaction.model.js';
import * as auditService from './audit.service.js';

const REASONS = { 'Add stock': 'RECEIVED', 'Wrong entry correction': 'WRONG_ENTRY' };
const TYPES = {
    IMPORT: 'IN',
    WRITE_OFF: 'SCRAP',
    USAGE: 'OUT',
    ADJUST: 'ADJUSTMENT',
    RETURN: 'RETURN'
};

async function resolveReason(request, code, type) {
    const reason = await reasonModel.getByCode(REASONS[code] || code, request);
    if (
        !reason ||
        !reason.applicable_types
            .split(',')
            .map((value) => value.trim())
            .includes(type)
    )
        throw new Error('Invalid transaction reason.');
    return reason;
}

export async function recordMovement(data) {
    return withTransaction(async (request) => {
        const type = TYPES[data.transactionType] || data.transactionType;
        const transactionQuantity =
            type === 'IN' || type === 'RETURN'
                ? Math.abs(data.quantity)
                : type === 'OUT' || type === 'SCRAP'
                  ? -Math.abs(data.quantity)
                  : Number(data.quantity);
        // A part scrapped from a machine was already removed from warehouse stock when installed.
        const stockDelta = data.machineId && type === 'SCRAP' ? 0 : transactionQuantity;
        const reason = await resolveReason(request, data.reasonCode || data.reason, type);
        const updated = await request()
            .input('id', sql.Int, data.materialId)
            .input('delta', sql.Decimal(18, 2), stockDelta)
            .query(
                `UPDATE materials.materials SET current_stock=current_stock+@delta, updated_at=GETDATE() OUTPUT INSERTED.current_stock WHERE id=@id AND current_stock+@delta>=0`
            );
        if (!updated.recordset.length) return { updated: false, insufficientStock: true };
        if (data.machineId && ['OUT', 'RETURN', 'SCRAP'].includes(type)) {
            const installedDelta =
                type === 'OUT' ? Math.abs(data.quantity) : -Math.abs(data.quantity);
            const relation = await request()
                .input('machineId', sql.Int, data.machineId)
                .input('materialId', sql.Int, data.materialId)
                .input('installedDelta', sql.Decimal(18, 2), installedDelta)
                .query(
                    `UPDATE materials.machine_items SET quantity_installed=quantity_installed+@installedDelta, updated_at=GETDATE() WHERE machine_id=@machineId AND material_id=@materialId AND status='Installed' AND removed_at IS NULL AND quantity_installed+@installedDelta>=0`
                );
            if (!relation.rowsAffected[0]) {
                const removingFromMachine = ['RETURN', 'SCRAP'].includes(type);
                const error = new Error(
                    type === 'RETURN'
                        ? 'Cannot return more material than is installed on this machine.'
                        : type === 'SCRAP'
                          ? 'Cannot replace more material than is installed on this machine.'
                          : 'Material assignment not found.'
                );
                error.code = removingFromMachine ? 'INSUFFICIENT_INSTALLED' : 'MATERIAL_NOT_ASSIGNED';
                throw error;
            }
        }
        await transactionModel.create(request, {
            ...data,
            transactionType: type,
            quantity: transactionQuantity,
            reasonId: reason.id,
            createdBy: data.createdBy
        });
        await auditService.log(request, {
            userId: data.createdBy,
            action: 'INVENTORY_MOVEMENT',
            entityType: 'material',
            entityId: data.materialId,
            newValues: JSON.stringify({ type, quantity: transactionQuantity })
        });
        return { updated: true, inventory: Number(updated.recordset[0].current_stock) };
    });
}

export async function getSummary() {
    const result = await (await getConnection())
        .request()
        .query(
            `SELECT
                m.*,
                CASE WHEN m.current_stock<=m.minimum_stock THEN 1 ELSE 0 END AS is_low_stock,
                (SELECT COUNT(*) FROM materials.inventory_transactions t WHERE t.material_id=m.id AND t.created_at>=DATEADD(DAY,-30,GETDATE())) AS movement_count,
                (SELECT COALESCE(SUM(t.quantity), 0) FROM materials.inventory_transactions t WHERE t.material_id=m.id AND t.transaction_type='IN' AND t.quantity>0) AS history_stock,
                f.object_key,
                latest_price.unit_price,
                machine_list.machine_list_json
            FROM materials.materials m
            OUTER APPLY (
                SELECT TOP 1 object_key
                FROM materials.system_files
                WHERE entity_type='material' AND entity_id=m.id
                ORDER BY created_at DESC
            ) f
            OUTER APPLY (
                SELECT TOP 1 t.unit_price
                FROM materials.inventory_transactions t
                WHERE t.material_id=m.id
                    AND t.transaction_type='IN'
                    AND t.quantity>0
                    AND t.unit_price IS NOT NULL
                ORDER BY t.created_at DESC, t.id DESC
            ) latest_price
            OUTER APPLY (
                SELECT (
                    SELECT mi.machine_id AS id, machine.name
                    FROM materials.machine_items mi
                    JOIN materials.machines machine ON machine.id=mi.machine_id
                    WHERE mi.material_id=m.id
                        AND mi.status='Installed'
                        AND mi.removed_at IS NULL
                    ORDER BY machine.name
                    FOR JSON PATH
                ) AS machine_list_json
            ) machine_list
            ORDER BY m.name`
        );
    const rows = result.recordset.map((row) => ({
        ...row,
        inventory: Number(row.current_stock) || 0,
        stock: Number(row.current_stock) || 0,
        history_stock: Number(row.history_stock) || 0,
        unit_price: row.unit_price == null ? null : Number(row.unit_price),
        machines: JSON.parse(row.machine_list_json || '[]'),
        lowStock: Number(row.is_low_stock) === 1,
        image_url: row.object_key
            ? `${process.env.MINIO_PUBLIC_URL || process.env.MINIO_ENDPOINT || ''}/${process.env.MINIO_BUCKET || ''}/${row.object_key}`
            : null
    }));
    rows.forEach((row) => {
        row.machine_name = row.machines[0]?.name || null;
        row.machine_list_json = JSON.stringify(row.machines);
    });
    return {
        totalItems: rows.length,
        totalStock: rows.reduce((sum, row) => sum + row.stock, 0),
        lowStock: rows.filter((row) => row.lowStock).length,
        recentMovements: rows.reduce((sum, row) => sum + Number(row.movement_count || 0), 0),
        rows
    };
}

export async function getHistory(materialId) {
    const material = await materialModel.getById(materialId);
    if (!material) return { stock: 0, minimumStock: 0, imports: [], usages: [] };
    const result = await (await getConnection())
        .request()
        .input('id', sql.Int, materialId)
        .query(
            `SELECT TOP 20 t.*, r.name AS reason_name, m.name AS machine_name FROM materials.inventory_transactions t JOIN materials.transaction_reasons r ON r.id=t.reason_id LEFT JOIN materials.machines m ON m.id=t.machine_id WHERE t.material_id=@id ORDER BY t.created_at DESC`
        );
    return {
        stock: Number(material.current_stock) || 0,
        minimumStock: Number(material.minimum_stock) || 0,
        imports: result.recordset
            .filter((row) => ['IN', 'RETURN'].includes(row.transaction_type))
            .map((row) => ({
                date: row.created_at,
                quantity: Math.abs(Number(row.quantity)),
                source: row.notes || row.transaction_type,
                createdBy: row.created_by
            })),
        usages: result.recordset
            .filter((row) => ['OUT', 'SCRAP', 'ADJUSTMENT'].includes(row.transaction_type))
            .map((row) => ({
                date: row.created_at,
                quantity: Math.abs(Number(row.quantity)),
                machine: row.machine_name || 'Adjustment',
                reason: row.reason_name || '-',
                createdBy: row.created_by
            }))
    };
}
