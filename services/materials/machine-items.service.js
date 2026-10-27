import { query } from '../../utils/postgres.js';
import * as machineItemModel from '../../models/materials/machine-item.model.js';
import { recordMovement } from './inventory.service.js';
export const getByMachine = machineItemModel.getByMachineId;
export async function install(machineId, materialId, quantity, createdBy) {
    return recordMovement({ materialId,machineId,quantity,transactionType:'OUT',reasonCode:'MACHINE_INSTALLATION',createdBy });
}
export async function uninstall(machineId, materialId, quantity, createdBy, type = 'RETURN') {
    return recordMovement({ materialId,machineId,quantity,transactionType:type,reasonCode:type === 'SCRAP' ? 'DAMAGED' : 'MATERIAL_REMOVAL',createdBy });
}
export async function replace(machineId, materialId, quantity, createdBy) {
    return uninstall(machineId, materialId, quantity, createdBy, 'SCRAP');
}
export async function remove(machineId, materialId) {
    const result = await query(`
        UPDATE materials.machine_items SET status='Removed',removed_at=timezone('UTC',now()),updated_at=timezone('UTC',now())
        WHERE machine_id=$1 AND material_id=$2 AND status='Installed' AND removed_at IS NULL
          AND quantity_installed=0 RETURNING material_id
    `, [machineId,materialId]);
    if (result.rowCount) return { removed:true, objectKeys:[] };
    const existing = await query(`SELECT id FROM materials.machine_items WHERE machine_id=$1 AND material_id=$2 AND status='Installed' AND removed_at IS NULL`, [machineId,materialId]);
    return { removed:false, inUse:existing.rowCount > 0, objectKeys:[] };
}
