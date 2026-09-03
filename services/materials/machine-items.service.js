import { withTransaction } from '../../models/materials/transaction.js';
import * as machineItemModel from '../../models/materials/machine-item.model.js';
import { recordMovement } from './inventory.service.js';
import { sql } from '../../db.js';
export const getByMachine = machineItemModel.getByMachineId;
export async function install(machineId, materialId, quantity, createdBy) {
    return recordMovement({
        materialId,
        machineId,
        quantity,
        transactionType: 'OUT',
        reasonCode: 'MACHINE_INSTALLATION',
        createdBy
    });
}
export async function uninstall(machineId, materialId, quantity, createdBy, type = 'RETURN') {
    return recordMovement({
        materialId,
        machineId,
        quantity,
        transactionType: type,
        reasonCode: type === 'SCRAP' ? 'DAMAGED' : 'MATERIAL_REMOVAL',
        createdBy
    });
}

export async function replace(machineId, materialId, quantity, createdBy) {
    return uninstall(machineId, materialId, quantity, createdBy, 'SCRAP');
}
export async function remove(machineId, materialId) {
    return withTransaction(async (request) => {
        const result = await request()
            .input('machineId', sql.Int, machineId)
            .input('materialId', sql.Int, materialId)
            .query(
                `UPDATE materials.machine_items
                 SET status='Removed', removed_at=GETDATE(), updated_at=GETDATE()
                 OUTPUT INSERTED.material_id
                 WHERE machine_id=@machineId AND material_id=@materialId
                    AND status='Installed' AND removed_at IS NULL`
            );
        return { removed: result.recordset.length > 0, objectKeys: [] };
    });
}
