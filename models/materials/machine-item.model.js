import { query } from '../../utils/postgres.js';

export async function getByMachineId(machineId) {
    const result = await query(`
        SELECT m.id, mi.machine_id, mi.quantity_installed, mi.location AS machine_part, m.code, m.name,
            m.model, m.supplier, m.remark, m.current_stock, f.object_key, mi.updated_at AS last_change,
            COALESCE((SELECT SUM(CASE WHEN t.transaction_type='OUT' THEN ABS(t.quantity)
                WHEN t.transaction_type='RETURN' THEN -ABS(t.quantity) ELSE 0 END)
                FROM materials.inventory_transactions t WHERE t.material_id=mi.material_id
                AND t.machine_id=mi.machine_id), 0) AS total_issued
        FROM materials.machine_items mi JOIN materials.materials m ON m.id=mi.material_id
        LEFT JOIN LATERAL (SELECT object_key FROM materials.system_files
            WHERE entity_type='material' AND entity_id=m.id ORDER BY created_at DESC, id DESC LIMIT 1) f ON true
        WHERE mi.machine_id=$1 AND mi.status='Installed' AND mi.removed_at IS NULL ORDER BY m.name
    `, [machineId]);
    return result.rows;
}
