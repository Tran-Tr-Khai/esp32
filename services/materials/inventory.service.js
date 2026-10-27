import { query, withTransaction } from '../../utils/postgres.js';

const TYPES = { IMPORT: 'IN', WRITE_OFF: 'SCRAP', USAGE: 'OUT', ADJUST: 'ADJUSTMENT', RETURN: 'RETURN' };
const REASONS = { 'Add stock': 'RECEIVED', 'Wrong entry correction': 'WRONG_ENTRY' };

export async function recordMovement(data) {
    return withTransaction(async (client) => {
        const type = TYPES[data.transactionType] || data.transactionType;
        const quantity = Number(data.quantity);
        if (!Number.isFinite(quantity) || quantity === 0 || !['IN','OUT','RETURN','SCRAP','ADJUSTMENT'].includes(type))
            throw new Error('Invalid inventory movement.');
        const signed = type === 'IN' || type === 'RETURN' ? Math.abs(quantity)
            : type === 'OUT' || type === 'SCRAP' ? -Math.abs(quantity) : quantity;
        const reason = await client.query('SELECT id, applicable_types FROM materials.transaction_reasons WHERE code=$1 AND is_active', [REASONS[data.reasonCode || data.reason] || data.reasonCode || data.reason]);
        if (!reason.rowCount || !reason.rows[0].applicable_types.split(',').map((v) => v.trim()).includes(type))
            throw new Error('Invalid transaction reason.');
        const stockDelta = data.machineId && type === 'SCRAP' ? 0 : signed;
        const stock = await client.query(`
            UPDATE materials.materials SET current_stock=current_stock+$2,
                unit_price=CASE WHEN $3='IN' AND $4::numeric IS NOT NULL THEN $4 ELSE unit_price END,
                updated_at=timezone('UTC',now())
            WHERE id=$1 AND current_stock+$2>=0 RETURNING current_stock
        `, [data.materialId, stockDelta, type, data.unitPrice ?? null]);
        if (!stock.rowCount) return { updated: false, insufficientStock: true };
        if (data.machineId && ['OUT','RETURN','SCRAP'].includes(type)) {
            const delta = type === 'OUT' ? Math.abs(quantity) : -Math.abs(quantity);
            const item = await client.query(`
                UPDATE materials.machine_items SET quantity_installed=quantity_installed+$3,updated_at=timezone('UTC',now())
                WHERE machine_id=$1 AND material_id=$2 AND status='Installed' AND removed_at IS NULL
                AND quantity_installed+$3>=0 RETURNING id
            `, [data.machineId,data.materialId,delta]);
            if (!item.rowCount) {
                const error = new Error(type === 'OUT' ? 'Material assignment not found.' : 'Cannot remove more material than is installed on this machine.');
                error.code = type === 'OUT' ? 'MATERIAL_NOT_ASSIGNED' : 'INSUFFICIENT_INSTALLED';
                throw error;
            }
        }
        await client.query(`
            INSERT INTO materials.inventory_transactions (material_id,transaction_type,quantity,unit_price,machine_id,reason_id,reference_type,reference_id,notes,created_by)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
        `, [data.materialId,type,signed,data.unitPrice ?? null,data.machineId || null,reason.rows[0].id,
            data.referenceType || null,data.referenceId || null,data.notes || data.source || null,data.createdBy]);
        if (data.createdBy) await client.query(`
            INSERT INTO materials.audit_logs (user_id,action,entity_type,entity_id,new_values)
            VALUES ($1,'INVENTORY_MOVEMENT','material',$2,$3)
        `, [data.createdBy,data.materialId,JSON.stringify({ type, quantity: signed })]);
        return { updated: true, inventory: Number(stock.rows[0].current_stock) };
    });
}

export async function getSummary() {
    const result = await query(`
        SELECT m.*, (m.current_stock<=m.minimum_stock) AS is_low_stock,
            (SELECT COUNT(*)::int FROM materials.inventory_transactions t WHERE t.material_id=m.id AND t.created_at>=timezone('UTC',now())-interval '30 days') AS movement_count,
            (SELECT COALESCE(SUM(t.quantity),0) FROM materials.inventory_transactions t WHERE t.material_id=m.id AND t.transaction_type='IN' AND t.quantity>0) AS history_stock,
            (SELECT object_key FROM materials.system_files WHERE entity_type='material' AND entity_id=m.id ORDER BY created_at DESC,id DESC LIMIT 1) AS object_key,
            COALESCE(m.unit_price, (SELECT unit_price FROM materials.inventory_transactions t WHERE t.material_id=m.id AND t.transaction_type='IN' AND t.quantity>0 AND t.unit_price IS NOT NULL ORDER BY t.created_at DESC,t.id DESC LIMIT 1)) AS unit_price,
            COALESCE((SELECT json_agg(json_build_object('id', machine.id, 'name', machine.name) ORDER BY machine.name)
                FROM materials.machine_items mi JOIN materials.machines machine ON machine.id=mi.machine_id
                WHERE mi.material_id=m.id AND mi.status='Installed' AND mi.removed_at IS NULL), '[]'::json) AS machines
        FROM materials.materials m ORDER BY m.name
    `);
    const rows = result.rows.map((row) => ({
        ...row, inventory: Number(row.current_stock), stock: Number(row.current_stock),
        history_stock: Number(row.history_stock), unit_price: row.unit_price == null ? null : Number(row.unit_price),
        lowStock: row.is_low_stock, machine_name: row.machines[0]?.name || null,
        machine_list_json: JSON.stringify(row.machines),
        image_url: row.object_key ? `${process.env.MINIO_PUBLIC_URL || process.env.MINIO_ENDPOINT || ''}/${process.env.MINIO_BUCKET || 'docs'}/${row.object_key}` : null
    }));
    return { totalItems: rows.length, totalStock: rows.reduce((sum,row) => sum+row.stock,0),
        lowStock: rows.filter((row) => row.lowStock).length,
        recentMovements: rows.reduce((sum,row) => sum+row.movement_count,0), rows };
}

export async function getHistory(materialId) {
    const material = await query('SELECT current_stock,minimum_stock FROM materials.materials WHERE id=$1', [materialId]);
    if (!material.rowCount) return { stock: 0, minimumStock: 0, imports: [], usages: [] };
    const result = await query(`
        SELECT t.*, r.name AS reason_name, m.name AS machine_name FROM materials.inventory_transactions t
        JOIN materials.transaction_reasons r ON r.id=t.reason_id LEFT JOIN materials.machines m ON m.id=t.machine_id
        WHERE t.material_id=$1 ORDER BY t.created_at DESC,t.id DESC LIMIT 20
    `, [materialId]);
    return { stock: Number(material.rows[0].current_stock), minimumStock: Number(material.rows[0].minimum_stock),
        imports: result.rows.filter((r) => ['IN','RETURN'].includes(r.transaction_type)).map((r) => ({
            date:r.created_at, quantity:Math.abs(Number(r.quantity)), source:r.notes || r.transaction_type, createdBy:r.created_by
        })),
        usages: result.rows.filter((r) => ['OUT','SCRAP','ADJUSTMENT'].includes(r.transaction_type)).map((r) => ({
            date:r.created_at, quantity:Math.abs(Number(r.quantity)), machine:r.machine_name || 'Adjustment',
            reason:r.reason_name || '-', createdBy:r.created_by
        })) };
}

export async function searchSuggestions(keyword, limit) {
    const result = await query(`
        SELECT *, current_stock AS inventory, current_stock AS stock, minimum_stock AS minimumStock
        FROM materials.materials WHERE name ILIKE '%' || $1 || '%' ORDER BY name LIMIT $2
    `, [keyword, Math.min(Math.max(Number.parseInt(limit,10) || 12,1),30)]);
    return result.rows.map((row) => ({ ...row, minimumStock: Number(row.minimum_stock) }));
}
