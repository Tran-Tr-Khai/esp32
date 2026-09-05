import { getConnection, sql } from '../../db.js';
export async function getByMachineId(machineId, request = null) {
    const result = await (request ? request() : (await getConnection()).request())
        .input('machineId', sql.Int, machineId)
        .query(
            `SELECT m.id, mi.machine_id, mi.quantity_installed, mi.location AS machine_part, m.code, m.name, m.model, m.supplier,
                    m.remark, m.current_stock, f.object_key, mi.updated_at AS last_change,
                    COALESCE(usage_history.total_issued, 0) AS total_issued
            FROM materials.machine_items mi JOIN materials.materials m
            ON m.id=mi.material_id
            OUTER APPLY (
                        SELECT TOP 1 object_key FROM materials.system_files
                            WHERE entity_type='material'
                            AND entity_id=m.id ORDER BY created_at DESC
            ) f
            OUTER APPLY (
                SELECT SUM(CASE
                    WHEN t.transaction_type='OUT' THEN ABS(t.quantity)
                    WHEN t.transaction_type='RETURN' THEN -ABS(t.quantity)
                    ELSE 0
                END) AS total_issued
                FROM materials.inventory_transactions t
                WHERE t.material_id=mi.material_id AND t.machine_id=mi.machine_id
                    AND t.transaction_type IN ('OUT', 'RETURN', 'SCRAP')
            ) usage_history
            WHERE mi.machine_id=@machineId AND mi.status='Installed' AND mi.removed_at IS NULL ORDER BY m.name`
        );
    return result.recordset;
}
