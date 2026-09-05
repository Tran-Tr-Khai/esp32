import * as materialModel from '../../models/materials/material.model.js';
import { getConnection, sql } from '../../db.js';
import { withTransaction } from '../../models/materials/transaction.js';
import * as transactionModel from '../../models/materials/inventory-transaction.model.js';
import * as reasonModel from '../../models/materials/transaction-reason.model.js';

export async function create(data) {
    return materialModel.create(data);
}

export async function update(id, data) {
    return withTransaction(async (request) => {
        const current = await materialModel.getById(id, request);
        if (!current) return null;

        const nextStock = Number(data.inventory ?? current.current_stock);
        const adjustment = nextStock - Number(current.current_stock);
        const material = await materialModel.update(
            id,
            { ...data, minimumStock: data.minimumStock },
            request
        );

        if (adjustment !== 0) {
            const reason = await reasonModel.getByCode('PHYSICAL_COUNT', request);
            if (!reason) throw new Error('Transaction reason is not configured.');
            await transactionModel.create(request, {
                materialId: id,
                transactionType: 'ADJUSTMENT',
                quantity: adjustment,
                reasonId: reason.id,
                notes: 'Stock adjusted from material edit',
                createdBy: data.createdBy
            });
            await request()
                .input('id', sql.Int, id)
                .input('stock', sql.Decimal(18, 2), nextStock)
                .query('UPDATE materials.materials SET current_stock=@stock WHERE id=@id');
        }
        if (data.unitPrice !== undefined && data.unitPrice !== null) {
            await request()
                .input('materialId', sql.Int, id)
                .input('unitPrice', sql.Decimal(18, 2), data.unitPrice)
                .query(`
                    UPDATE materials.inventory_transactions
                    SET unit_price=@unitPrice
                    WHERE id=(
                        SELECT TOP 1 id
                        FROM materials.inventory_transactions
                        WHERE material_id=@materialId AND transaction_type='IN' AND quantity>0
                        ORDER BY created_at DESC, id DESC
                    )
                `);
        }
        return material;
    });
}

export async function createInventoryItem(data) {
    return withTransaction(async (request) => {
        const material = await materialModel.create(data, request);
        const quantity = Number(data.initialStock) || 0;
        if (quantity > 0) {
            const reason = await reasonModel.getByCode('RECEIVED', request);
            if (!reason) throw new Error('Transaction reason is not configured.');
            await request()
                .input('id', sql.Int, material.id)
                .input('quantity', sql.Decimal(18, 2), quantity)
                .query(
                    'UPDATE materials.materials SET current_stock=current_stock+@quantity WHERE id=@id'
                );
            await transactionModel.create(request, {
                materialId: material.id,
                transactionType: 'IN',
                quantity,
                unitPrice: data.unitPrice,
                reasonId: reason.id,
                notes: data.source || 'Initial stock',
                createdBy: data.createdBy
            });
            material.current_stock = quantity;
        }
        return material;
    });
}

export async function createForMachine(machineId, data) {
    return withTransaction(async (request) => {
        const material = await materialModel.getById(data.materialId, request);
        if (!material) throw new Error('Selected material was not found in inventory.');
        const existingAssignment = await request()
            .input('machineId', sql.Int, machineId)
            .input('materialId', sql.Int, material.id)
            .query(
                `SELECT id, status, removed_at
                 FROM materials.machine_items
                 WHERE machine_id=@machineId AND material_id=@materialId`
            );
        if (
            existingAssignment.recordset.some(
                (assignment) => assignment.status === 'Installed' && assignment.removed_at == null
            )
        )
            return material;

        const quantityUsed = Number(data.quantityUsed) || 0;

        if (quantityUsed > 0) {
            const installReason = await reasonModel.getByCode('MACHINE_INSTALLATION', request);
            if (!installReason) throw new Error('Transaction reason is not configured.');
            const stock = await request()
                .input('id', sql.Int, material.id)
                .input('quantity', sql.Decimal(18, 2), quantityUsed)
                .query(
                    'UPDATE materials.materials SET current_stock=current_stock-@quantity OUTPUT INSERTED.current_stock WHERE id=@id AND current_stock>=@quantity'
                );
            if (!stock.recordset.length) throw new Error('Insufficient material inventory.');
            await transactionModel.create(request, {
                materialId: material.id,
                transactionType: 'OUT',
                quantity: -quantityUsed,
                machineId,
                reasonId: installReason.id,
                notes: 'Material installation',
                createdBy: data.createdBy
            });
        }

        await request()
            .input('machineId', sql.Int, machineId)
            .input('materialId', sql.Int, material.id)
            .input('quantity', sql.Decimal(18, 2), quantityUsed)
            .input('machinePart', sql.NVarChar(150), data.machinePart?.trim() || null).query(`
			MERGE materials.machine_items AS target
			USING (SELECT @machineId AS machine_id, @materialId AS material_id) AS source
			ON target.machine_id=source.machine_id AND target.material_id=source.material_id
			WHEN MATCHED THEN UPDATE SET quantity_installed=@quantity, location=COALESCE(@machinePart, location), status='Installed', removed_at=NULL, installed_at=COALESCE(installed_at, GETDATE()), updated_at=GETDATE()
				WHEN NOT MATCHED THEN INSERT (machine_id,material_id,quantity_installed,location,installed_at) VALUES (@machineId,@materialId,@quantity,@machinePart,GETDATE());
            `);
        await request()
            .input('machineId', sql.Int, machineId)
            .input('materialId', sql.Int, material.id)
            .input('quantityRequired', sql.Decimal(18, 2), Number(data.quantityRequired) || 1)
            .query(`
                MERGE materials.machine_bom AS target
                USING (SELECT @machineId AS machine_id, @materialId AS material_id) AS source
                ON target.machine_id=source.machine_id AND target.material_id=source.material_id
                WHEN MATCHED THEN UPDATE SET quantity_required=@quantityRequired, is_active=1, updated_at=GETDATE()
                WHEN NOT MATCHED THEN INSERT (machine_id, material_id, quantity_required)
                    VALUES (@machineId, @materialId, @quantityRequired);
            `);
        return material;
    });
}

export async function remove(id) {
    const result = await (await getConnection())
        .request()
        .input('id', sql.Int, id)
        .query('SELECT COUNT(*) AS count FROM materials.machine_items WHERE material_id=@id');
    if (result.recordset[0].count > 0) return { deleted: false, inUse: true, objectKeys: [] };
    const history = await (await getConnection())
        .request()
        .input('id', sql.Int, id)
        .query('SELECT COUNT(*) AS count FROM materials.inventory_transactions WHERE material_id=@id');
    if (history.recordset[0].count > 0)
        return { deleted: false, inUse: false, hasHistory: true, objectKeys: [] };
    const deleted = await (await getConnection())
        .request()
        .input('id', sql.Int, id)
        .query('DELETE FROM materials.materials OUTPUT DELETED.id WHERE id=@id');
    return { deleted: deleted.recordset.length > 0, inUse: false, hasHistory: false, objectKeys: [] };
}
