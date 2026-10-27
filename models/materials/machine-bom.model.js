import { query } from '../../utils/postgres.js';
export async function getByMachineId(machineId) {
    const result = await query(`
        SELECT b.*, m.name, m.model, m.current_stock FROM materials.machine_bom b
        JOIN materials.materials m ON m.id=b.material_id
        WHERE b.machine_id=$1 AND b.is_active ORDER BY b.position_no, m.name
    `, [machineId]);
    return result.rows;
}
