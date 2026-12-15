import { createDomainError } from './domain-error.js';
import {
    getAssetCatalog,
    insertAssetMachine,
    registerRepairHistoryMachines,
    setAssetMachineImage,
    updateAssetMachine,
    upsertSheetMachines
} from '../../models/erpmro/asset.model.js';

export function isMaintenanceEligible(machine) {
    return Boolean(machine && machine.is_mro_required !== false && !machine.retired_at);
}

export async function readCreatedMachines() {
    const data = await getAssetCatalog();
    return { machines: data.assets_machines };
}

export function validateMachineDraft(input, data, { excludeMachineId = null } = {}) {
    const code = String(input.code || '')
        .trim()
        .toUpperCase();
    const name = String(input.name || '').trim();
    const site = data.assets_sites.find((item) => item.code === input.siteCode);
    if (!site) throw createDomainError('Chọn nhà máy hợp lệ.');
    if (!/^[A-Z0-9][A-Z0-9-]{1,79}$/.test(code))
        throw createDomainError('Mã thiết bị cần 2–80 ký tự, gồm chữ, số và dấu gạch ngang.');
    if (!name || name.length > 200) throw createDomainError('Tên thiết bị cần từ 1 đến 200 ký tự.');
    if (
        data.assets_machines.some(
            (item) => item.id !== excludeMachineId && item.code.toUpperCase() === code
        )
    )
        throw createDomainError('Mã thiết bị đã tồn tại.', 409);

    const locationId = input.locationId ? Number(input.locationId) : null;
    if (
        locationId !== null &&
        (!Number.isInteger(locationId) ||
            !data.assets_locations.some(
                (item) => item.id === locationId && item.site_id === site.id
            ))
    )
        throw createDomainError('Khu vực không thuộc nhà máy đã chọn.');

    const teamId = input.teamId ? Number(input.teamId) : null;
    if (
        teamId !== null &&
        (!Number.isInteger(teamId) || !data.assets_teams.some((item) => item.id === teamId))
    )
        throw createDomainError('Nhóm phụ trách không hợp lệ.');

    const groupCode = String(input.groupCode || '')
        .trim()
        .toUpperCase();
    if (groupCode && !/^[A-Z0-9-]{1,40}$/.test(groupCode))
        throw createDomainError('Nhóm thiết bị chỉ gồm chữ, số và dấu gạch ngang.');
    const optional = (value, max) =>
        String(value || '')
            .trim()
            .slice(0, max) || null;
    return {
        code,
        name,
        site_id: site.id,
        location_id: locationId,
        group_code: groupCode || null,
        machine_type: optional(input.machineType, 200),
        function_description: optional(input.functionDescription, 2000),
        dimensions: optional(input.dimensions, 1000),
        model: optional(input.model, 150),
        manufacturer: optional(input.manufacturer, 150),
        is_mro_required: true,
        retired_at: null,
        team_id: teamId
    };
}

export async function createMachine(input, baseData) {
    const draft = validateMachineDraft(input, baseData);
    try {
        return await insertAssetMachine({
            ...draft,
            source: 'manual',
            source_reference: null,
            source_workshop: null,
            team_override: true,
            image_filename: null
        });
    } catch (error) {
        if (error.code === '23505') throw createDomainError('Mã thiết bị đã tồn tại.', 409);
        throw error;
    }
}

export async function updateMachine(machineId, input, data) {
    const existing = data.assets_machines.find(
        (machine) => Number(machine.id) === Number(machineId)
    );
    if (!existing) throw createDomainError('Không tìm thấy thiết bị.', 404);
    const draft = validateMachineDraft({ ...input, code: existing.code }, data, {
        excludeMachineId: existing.id
    });
    const machine = await updateAssetMachine(existing.id, draft);
    if (!machine) throw createDomainError('Không tìm thấy thiết bị.', 404);
    return machine;
}

export async function importSourceMachines(rows, baseData) {
    try {
        return await upsertSheetMachines(rows, baseData.assets_locations);
    } catch (error) {
        if (error.code === '23505') throw createDomainError('Mã thiết bị đã tồn tại.', 409);
        throw error;
    }
}

export async function importRepairHistoryMachines(records, baseData) {
    return registerRepairHistoryMachines(records, baseData.assets_locations);
}

export async function setMachineImage(machineId, filename) {
    const machine = await setAssetMachineImage(machineId, filename);
    if (!machine) throw createDomainError('Không tìm thấy thiết bị.', 404);
    return machine;
}
