import { query, withTransaction } from '../../utils/postgres.js';

async function insertMaterial(client, data) {
    const result = await client.query(`
        INSERT INTO materials.materials (code,name,expiry_date,operating_life_months,model,supplier,minimum_stock,remark,unit_price)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *
    `, [data.code || null,data.name,data.expiryDate || null,data.operatingLifeMonths || null,data.model || null,
        data.supplier || null,data.minimumStock ?? 2,data.remark || null,data.unitPrice ?? null]);
    return result.rows[0];
}
async function logTransaction(client, data) {
    const reason = await client.query('SELECT id FROM materials.transaction_reasons WHERE code=$1 AND is_active', [data.reason]);
    if (!reason.rowCount) throw new Error('Transaction reason is not configured.');
    await client.query(`
        INSERT INTO materials.inventory_transactions (material_id,transaction_type,quantity,unit_price,machine_id,reason_id,notes,created_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
    `, [data.materialId,data.type,data.quantity,data.unitPrice ?? null,data.machineId || null,reason.rows[0].id,data.notes || null,data.createdBy]);
}
export async function createInventoryItem(data) {
    return withTransaction(async (client) => {
        const material = await insertMaterial(client, data);
        const quantity = Number(data.initialStock) || 0;
        if (quantity > 0) {
            await client.query('UPDATE materials.materials SET current_stock=$2 WHERE id=$1', [material.id,quantity]);
            await logTransaction(client, { materialId:material.id,type:'IN',quantity,unitPrice:data.unitPrice,reason:'RECEIVED',notes:data.source || 'Initial stock',createdBy:data.createdBy });
            material.current_stock = quantity;
        }
        return material;
    });
}
export async function update(id, data) {
    return withTransaction(async (client) => {
        const existing = await client.query('SELECT * FROM materials.materials WHERE id=$1 FOR UPDATE', [id]);
        if (!existing.rowCount) return null;
        const current = existing.rows[0];
        const nextStock = data.inventory === undefined ? Number(current.current_stock) : Number(data.inventory);
        const adjustment = nextStock - Number(current.current_stock);
        const result = await client.query(`
            UPDATE materials.materials SET code=COALESCE($2,code),name=$3,expiry_date=$4,operating_life_months=$5,
                model=$6,supplier=$7,minimum_stock=$8,remark=$9,current_stock=$10,
                unit_price=COALESCE($11,unit_price),updated_at=timezone('UTC',now()) WHERE id=$1 RETURNING *
        `, [id,data.code ?? null,data.name,data.expiryDate || null,data.operatingLifeMonths || null,data.model || null,
            data.supplier || null,data.minimumStock ?? current.minimum_stock,data.remark || null,nextStock,data.unitPrice ?? null]);
        if (adjustment !== 0) await logTransaction(client, { materialId:id,type:'ADJUSTMENT',quantity:adjustment,
            reason:'PHYSICAL_COUNT',notes:'Stock adjusted from material edit',createdBy:data.createdBy });
        return result.rows[0];
    });
}
export async function createForMachine(machineId, data) {
    return withTransaction(async (client) => {
        const material = await client.query('SELECT * FROM materials.materials WHERE id=$1 FOR UPDATE', [data.materialId]);
        if (!material.rowCount) throw new Error('Selected material was not found in inventory.');
        const existing = await client.query(`
            SELECT id FROM materials.machine_items WHERE machine_id=$1 AND material_id=$2 AND status='Installed' AND removed_at IS NULL
        `, [machineId,data.materialId]);
        if (existing.rowCount) return material.rows[0];
        const quantity = Number(data.quantityUsed) || 0;
        if (quantity > 0) {
            const stock = await client.query('UPDATE materials.materials SET current_stock=current_stock-$2 WHERE id=$1 AND current_stock >= $2 RETURNING id', [data.materialId,quantity]);
            if (!stock.rowCount) throw new Error('Insufficient material inventory.');
            await logTransaction(client, { materialId:data.materialId,type:'OUT',quantity:-quantity,machineId,
                reason:'MACHINE_INSTALLATION',notes:'Material installation',createdBy:data.createdBy });
        }
        await client.query(`
            INSERT INTO materials.machine_items (machine_id,material_id,quantity_installed,location,installed_at)
            VALUES ($1,$2,$3,$4,timezone('UTC',now()))
            ON CONFLICT (machine_id,material_id) DO UPDATE SET quantity_installed=EXCLUDED.quantity_installed,
                location=COALESCE(EXCLUDED.location,materials.machine_items.location),status='Installed',removed_at=NULL,
                installed_at=timezone('UTC',now()),updated_at=timezone('UTC',now())
        `, [machineId,data.materialId,quantity,data.machinePart?.trim() || null]);
        await client.query(`
            INSERT INTO materials.machine_bom (machine_id,material_id,quantity_required) VALUES ($1,$2,$3)
            ON CONFLICT (machine_id,material_id) DO UPDATE SET quantity_required=EXCLUDED.quantity_required,
                is_active=true,updated_at=timezone('UTC',now())
        `, [machineId,data.materialId,Number(data.quantityRequired) || 1]);
        return material.rows[0];
    });
}
export async function remove(id) {
    return withTransaction(async (client) => {
        const material = await client.query('SELECT id FROM materials.materials WHERE id=$1 FOR UPDATE', [id]);
        if (!material.rowCount) return { deleted:false, inUse:false, hasHistory:false, objectKeys:[] };
        const usage = await client.query(`
            SELECT EXISTS(SELECT 1 FROM materials.machine_items WHERE material_id=$1) AS in_use,
                EXISTS(SELECT 1 FROM materials.inventory_transactions WHERE material_id=$1) AS has_history
        `, [id]);
        if (usage.rows[0].in_use || usage.rows[0].has_history)
            return { deleted:false,inUse:usage.rows[0].in_use,hasHistory:usage.rows[0].has_history,objectKeys:[] };
        await client.query('DELETE FROM materials.machine_bom WHERE material_id=$1', [id]);
        const images = await client.query(`DELETE FROM materials.system_files WHERE entity_type='material' AND entity_id=$1 RETURNING object_key`, [id]);
        await client.query('DELETE FROM materials.materials WHERE id=$1', [id]);
        return { deleted:true,inUse:false,hasHistory:false,objectKeys:images.rows.map((image) => image.object_key) };
    });
}
