import { getConnection, sql } from '../../db.js';
export async function getByMachineId(machineId) {
    const result = await (await getConnection())
        .request()
        .input('machineId', sql.Int, machineId)
        .query(
            `SELECT b.*, m.name, m.model, m.current_stock
            FROM materials.machine_bom b
            JOIN materials.materials m ON m.id=b.material_id
            WHERE b.machine_id=@machineId AND b.is_active=1
            ORDER BY b.position_no, m.name`
        );
    return result.recordset;
}
