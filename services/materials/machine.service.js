import * as machineModel from '../../models/materials/machine.model.js';
import * as bomService from './bom.service.js';
import * as machineItemsService from './machine-items.service.js';
import { withTransaction } from '../../utils/postgres.js';
export const search = machineModel.search;

function withImageUrl(item) {
    const endpoint = (process.env.MINIO_PUBLIC_URL || process.env.MINIO_ENDPOINT || '').replace(/\/$/, '');
    return { ...item, image_url: item.object_key ? `${endpoint}/${process.env.MINIO_BUCKET || 'docs'}/${item.object_key}` : null };
}

export async function getByWorkshop(workshopId, filters = {}) {
    return (await machineModel.getByWorkshop(workshopId, filters)).map((machine) => ({
        ...withImageUrl(machine), responsible_teams: JSON.parse(machine.responsible_teams_json || '[]')
    }));
}
export async function create(data) {
    return withTransaction(async (client) => {
        const machine = await machineModel.create(data, client);
        await machineModel.replaceTeams(machine.id, data.teamIds, client);
        return machine;
    });
}
export async function update(id, data) {
    return withTransaction(async (client) => {
        const machine = await machineModel.update(id, data, client);
        if (machine) await machineModel.replaceTeams(id, data.teamIds, client);
        return machine;
    });
}
export async function remove(id) {
    return withTransaction(async (client) => {
        const machine = await client.query('SELECT id FROM materials.machines WHERE id=$1 FOR UPDATE', [id]);
        if (!machine.rowCount) return { deleted: false, objectKeys: [] };
        const inUse = await client.query(`SELECT EXISTS(SELECT 1 FROM materials.machine_items WHERE machine_id=$1 AND quantity_installed>0) OR EXISTS(SELECT 1 FROM materials.inventory_transactions WHERE machine_id=$1) AS blocked`, [id]);
        if (inUse.rows[0].blocked) return { deleted: false, inUse: true, objectKeys: [] };
        await client.query('DELETE FROM materials.machine_items WHERE machine_id=$1', [id]);
        await client.query('DELETE FROM materials.machine_bom WHERE machine_id=$1', [id]);
        const images = await client.query(`DELETE FROM materials.system_files WHERE entity_type='machine' AND entity_id=$1 RETURNING object_key`, [id]);
        await client.query('DELETE FROM materials.machines WHERE id=$1', [id]);
        return { deleted: true, objectKeys: images.rows.map((row) => row.object_key) };
    });
}
export async function getDetail(id) {
    const machine = await machineModel.getById(id);
    if (!machine) return null;
    const [items, bom] = await Promise.all([machineItemsService.getByMachine(id), bomService.getByMachine(id)]);
    const materials = items.map((item) => ({
        ...withImageUrl(item), machine_id: id, inventory: Number(item.current_stock) || 0,
        quantity_required: item.quantity_installed
    }));
    machine.responsible_teams = JSON.parse(machine.responsible_teams_json || '[]');
    return { machine: withImageUrl(machine), materials, bom };
}
