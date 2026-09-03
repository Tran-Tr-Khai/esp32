import * as teamModel from '../../models/materials/team.model.js';
import * as workshopModel from '../../models/materials/workshop.model.js';
import * as machineService from './machine.service.js';
import * as materialService from './material.service.js';
import * as inventoryService from './inventory.service.js';
import * as machineItemsService from './machine-items.service.js';
import * as fileModel from '../../models/materials/system-file.model.js';

export const getTeams = teamModel.getAll;
export const getWorkshops = workshopModel.getAll;
export const getWorkshop = workshopModel.getById;
export const getMachinesByWorkshop = machineService.getByWorkshop;
export const searchMachineSuggestions = async (data) =>
    (await machineService.search(data)).map((row) => ({
        ...row,
        storageLocation: row.storage_location || ''
    }));
export const searchMaterialSuggestions = async ({ q = '', limit = 12 }) => {
    const summary = await inventoryService.getSummary();
    return summary.rows
        .filter((row) => !q || row.name.toLowerCase().includes(q.toLowerCase()))
        .slice(0, limit)
        .map((row) => ({
            ...row,
            minimumStock: row.minimum_stock
        }));
};
export const getMachineDetail = machineService.getDetail;
export const getInventorySummary = inventoryService.getSummary;
export const getInventoryHistory = inventoryService.getHistory;
export const recordInventoryMovement = inventoryService.recordMovement;
export const createInventoryItem = materialService.createInventoryItem;
export const updateInventoryItem = materialService.update;
export const createMachine = machineService.create;
export const deleteMachine = machineService.remove;
export const updateMachine = machineService.update;
export const createMaterialForMachine = materialService.createForMachine;
export const updateMaterial = materialService.update;
export const deleteMaterial = materialService.remove;
export const addMaterialUsage = machineItemsService.install;
export const removeMaterialUsage = machineItemsService.uninstall;
export const replaceMachineMaterial = machineItemsService.replace;
export const removeMaterialFromMachine = machineItemsService.remove;
export const getImage = fileModel.getByEntity;
export const saveImage = async (id, entityType, file) => {
    const image = await fileModel.create({
        entityId: id,
        entityType,
        fileName: file.fileName,
        objectKey: file.objectKey
    });
    return { ...image, file_url: file.fileUrl };
};
export const deleteImage = fileModel.deleteByEntity;
