import * as machineModel from '../../models/materials/machine.model.js';
import * as bomService from './bom.service.js';
import * as machineItemsService from './machine-items.service.js';
import { withTransaction } from '../../models/materials/transaction.js';
import { sql } from '../../db.js';
export const search = machineModel.search;

function withImageUrl(machine) {
    const publicEndpoint = (process.env.MINIO_PUBLIC_URL || process.env.MINIO_ENDPOINT || '').replace(
        /\/$/,
        ''
    );
    return {
        ...machine,
        image_url: machine.object_key
            ? `${publicEndpoint}/${process.env.MINIO_BUCKET || 'docs'}/${machine.object_key}`
            : null
    };
}

export async function getByWorkshop(workshopId, filters = {}) {
    return (await machineModel.getByWorkshop(workshopId, filters)).map((machine) => ({
        ...withImageUrl(machine),
        responsible_teams: JSON.parse(machine.responsible_teams_json || '[]')
    }));
}
export async function create(data) {
    return withTransaction(async (request) => {
        const machine = await machineModel.create(data, request);
        await machineModel.replaceTeams(machine.id, data.teamIds, request);
        return machine;
    });
}
export async function update(id, data) {
    return withTransaction(async (request) => {
        const machine = await machineModel.update(id, data, request);
        if (machine) await machineModel.replaceTeams(id, data.teamIds, request);
        return machine;
    });
}
export async function remove(id) {
    return withTransaction(async (request) => {
        const imageResult = await request()
            .input('machineId', sql.Int, id)
            .query(
                "SELECT object_key FROM materials.system_files WHERE entity_type='machine' AND entity_id=@machineId"
            );
        await request()
            .input('machineId', sql.Int, id)
            .query('DELETE FROM materials.machine_items WHERE machine_id=@machineId');
        await request()
            .input('machineId', sql.Int, id)
            .query('DELETE FROM materials.machine_bom WHERE machine_id=@machineId');
        await request()
            .input('machineId', sql.Int, id)
            .query('UPDATE materials.inventory_transactions SET machine_id=NULL WHERE machine_id=@machineId');
        await request()
            .input('machineId', sql.Int, id)
            .query(
                "DELETE FROM materials.system_files WHERE entity_type='machine' AND entity_id=@machineId"
            );
        const result = await request()
            .input('machineId', sql.Int, id)
            .query('DELETE FROM materials.machines OUTPUT DELETED.id WHERE id=@machineId');
        return {
            deleted: result.recordset.length > 0,
            objectKeys: imageResult.recordset.map((row) => row.object_key)
        };
    });
}
export async function getDetail(id) {
    const machine = await machineModel.getById(id);
    if (!machine) return null;
    const [items, bom] = await Promise.all([
        machineItemsService.getByMachine(id),
        bomService.getByMachine(id)
    ]);
    const materials = items.map((item) => ({
        ...withImageUrl(item),
        machine_id: id,
        inventory: Number(item.current_stock) || 0,
        quantity_required: item.quantity_installed
    }));
    machine.responsible_teams = JSON.parse(machine.responsible_teams_json || '[]');
    return { machine: withImageUrl(machine), materials, bom };
}
