import { getAssetCatalog } from '../../models/erpmro/asset.model.js';
import { getPartItems, getPartOperations } from '../../models/erpmro/part.model.js';
import { getRepairRecords } from '../../models/erpmro/repair.model.js';
import { todayInVietnam } from '../../utils/postgres.js';

const databaseMeta = () => ({
    timezone: 'Asia/Bangkok',
    asOfLocalDate: todayInVietnam()
});

export async function getDatabaseAssetData() {
    return { ...(await getAssetCatalog()), meta: databaseMeta() };
}

export async function getDatabaseRepairFormData() {
    const [assets, parts] = await Promise.all([getAssetCatalog(), getPartItems()]);
    return { ...assets, parts_items: parts, meta: databaseMeta() };
}

export async function getDatabaseMaintenanceData() {
    const [assets, parts, operations, repairs] = await Promise.all([
        getAssetCatalog(),
        getPartItems(),
        getPartOperations(),
        getRepairRecords()
    ]);
    return {
        ...assets,
        ...operations,
        parts_items: parts,
        maintenance_repair_records: repairs,
        meta: databaseMeta()
    };
}

export async function getMaintenanceDashboardData() {
    return getDatabaseMaintenanceData();
}

export async function getMachineDetailData(machineId) {
    const [assets, parts, operations, repairs] = await Promise.all([
        getAssetCatalog(),
        getPartItems(),
        getPartOperations(),
        getRepairRecords({ machineId })
    ]);
    return {
        ...assets,
        ...operations,
        parts_items: parts,
        maintenance_repair_records: repairs,
        meta: databaseMeta()
    };
}
