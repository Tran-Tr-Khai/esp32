import express from 'express';
import {
    createMachineHandler,
    createMaterialHandler,
    createInventoryItemHandler,
    addMaterialUsageHandler,
    recordInventoryMovementHandler,
    removeImage,
    removeMachine,
    removeMaterial,
    removeMaterialFromMachineHandler,
    removeMaterialUsageHandler,
    searchMaterialSuggestionsHandler,
    searchMachineSuggestionsHandler,
    updateMaterialHandler,
    updateInventoryItemHandler,
    updateMachineHandler,
    uploadImage
} from '../../controllers/materials.controller.js';
import { authenticate, authorize } from '../../middlewares/middleware.js';
import { upload } from '../../middlewares/upload.middleware.js';
import {
    getInventoryHistory,
    getInventorySummary,
    getMachineDetail,
    getMachinesByWorkshop,
    getTeam,
    getTeams,
    getWorkshopsByTeam,
    syncMaterialsSchema
} from '../../models/materials.model.js';

syncMaterialsSchema().catch((error) => console.error('[materials] Schema sync failed:', error));

let inventorySchemaReady = false;

async function ensureInventorySchema() {
    if (inventorySchemaReady) return;
    await syncMaterialsSchema();
    inventorySchemaReady = true;
}

const router = express.Router();
router.use(authenticate);
router.use(async (_req, _res, next) => {
    try {
        await ensureInventorySchema();
        next();
    } catch (error) {
        next(error);
    }
});

router.get('/', async (_req, res) => {
    try {
        const teams = await getTeams();
        const totalMachines = teams.reduce(
            (total, team) => total + Number(team.machine_count || 0),
            0
        );
        res.render('materials/index', {
            title: 'Materials',
            materialsPage: true,
            materialsOverview: true,
            teams,
            totalMachines,
            teamMachineChart: {
                labels: teams.map((team) => team.name),
                data: teams.map((team) => Number(team.machine_count || 0))
            },
            breadcrumbs: [{ name: 'Team', url: '/materials' }]
        });
    } catch (error) {
        console.error('[materials] GET /:', error);
        res.status(500).render('error', { message: 'Failed to load Materials.' });
    }
});

router.get('/inventory', async (_req, res) => {
    try {
        const summary = await getInventorySummary();
        res.render('materials/inventory', {
            title: 'Inventory',
            materialsPage: true,
            inventoryPage: true,
            summary,
            items: summary.rows,
            breadcrumbs: [{ name: 'Inventory', url: '/materials/inventory' }]
        });
    } catch (error) {
        console.error('[materials] GET /inventory:', error);
        res.status(500).render('error', { message: 'Failed to load inventory.' });
    }
});

router.get('/api/inventory', async (_req, res) => {
    try {
        const summary = await getInventorySummary();
        res.json(summary);
    } catch (error) {
        console.error('[materials] GET /api/inventory:', error);
        res.status(500).json({ error: 'Failed to load inventory summary.' });
    }
});

router.get('/api/inventory/:materialId/history', async (req, res) => {
    const materialId = Number.parseInt(req.params.materialId, 10);
    if (!materialId) {
        return res.status(400).json({ error: 'Invalid material id.' });
    }
    try {
        const history = await getInventoryHistory(materialId);
        res.json(history);
    } catch (error) {
        console.error('[materials] GET /api/inventory/:materialId/history:', error);
        res.status(500).json({ error: 'Failed to load inventory history.' });
    }
});

router.get('/team/:teamId', async (req, res) => {
    const teamId = Number.parseInt(req.params.teamId, 10);
    try {
        const team = await getTeam(teamId);
        if (!team) return res.status(404).render('error', { message: 'Materials team not found.' });
        const workshops = (await getWorkshopsByTeam(teamId)).map((workshop) => ({
            ...workshop,
            team_id: team.id
        }));
        res.render('materials/index', {
            title: `Materials - ${team.name}`,
            materialsPage: true,
            team,
            workshops,
            breadcrumbs: [
                { name: 'Team', url: '/materials' },
                { name: team.name, url: `/materials/team/${team.id}` }
            ]
        });
    } catch (error) {
        console.error('[materials] GET /team:', error);
        res.status(500).render('error', { message: 'Failed to load Materials workshops.' });
    }
});

router.get('/workshop/:workshopId', async (req, res) => {
    const workshopId = Number.parseInt(req.params.workshopId, 10);
    const teamId = Number.parseInt(req.query.team, 10);
    try {
        const team = await getTeam(teamId);
        if (!team || !workshopId)
            return res.status(404).render('error', { message: 'Materials workshop not found.' });
        const workshops = await getWorkshopsByTeam(teamId);
        const workshop = workshops.find((item) => item.id === workshopId);
        if (!workshop)
            return res.status(404).render('error', { message: 'Materials workshop not found.' });
        res.render('materials/index', {
            title: `Materials - ${workshop.name}`,
            materialsPage: true,
            team,
            workshop,
            machines: await getMachinesByWorkshop(teamId, workshopId),
            breadcrumbs: [
                { name: 'Team', url: '/materials' },
                { name: team.name, url: `/materials/team/${team.id}` },
                { name: workshop.name, url: `/materials/workshop/${workshop.id}?team=${team.id}` }
            ]
        });
    } catch (error) {
        console.error('[materials] GET /workshop:', error);
        res.status(500).render('error', { message: 'Failed to load workshop machines.' });
    }
});

router.get('/machine/:machineId', async (req, res) => {
    const machineId = Number.parseInt(req.params.machineId, 10);
    try {
        const detail = await getMachineDetail(machineId);
        if (!detail)
            return res.status(404).render('error', { message: 'Materials machine not found.' });
        const { machine } = detail;
        res.render('materials/index', {
            title: `Materials - ${machine.name}`,
            materialsPage: true,
            detail,
            breadcrumbs: [
                { name: 'Team', url: '/materials' },
                { name: machine.team_name, url: `/materials/team/${machine.team_id}` },
                {
                    name: machine.workshop_name,
                    url: `/materials/workshop/${machine.workshop_id}?team=${machine.team_id}`
                },
                { name: machine.name, url: `/materials/machine/${machine.id}` }
            ]
        });
    } catch (error) {
        console.error('[materials] GET /machine:', error);
        res.status(500).render('error', { message: 'Failed to load machine details.' });
    }
});

const manageMaterials = authorize(['ADMIN', 'USER1', 'SYSADMIN']);
router.post('/api/inventory/items', manageMaterials, async (req, res, next) => {
    try {
        return createInventoryItemHandler(req, res);
    } catch (error) {
        return next(error);
    }
});
router.put('/api/inventory/items/:materialId', manageMaterials, async (req, res, next) => {
    try {
        return updateInventoryItemHandler(req, res);
    } catch (error) {
        return next(error);
    }
});
router.post('/api/inventory/items/:materialId/movements', manageMaterials, async (req, res, next) => {
    try {
        return recordInventoryMovementHandler(req, res);
    } catch (error) {
        return next(error);
    }
});
router.delete('/api/inventory/items/:materialId', manageMaterials, removeMaterial);
router.post(
    '/api/images/:entityType/:entityId',
    manageMaterials,
    upload.single('image'),
    uploadImage
);
router.delete('/api/images/:entityType/:entityId', manageMaterials, removeImage);
router.get('/api/machines/suggestions', manageMaterials, searchMachineSuggestionsHandler);
router.get('/api/materials/suggestions', manageMaterials, searchMaterialSuggestionsHandler);
router.post('/api/machines', manageMaterials, upload.single('image'), createMachineHandler);
router.put(
    '/api/machines/:machineId',
    manageMaterials,
    upload.single('image'),
    updateMachineHandler
);
router.delete('/api/machines/:machineId', manageMaterials, removeMachine);
router.post(
    '/api/machines/:machineId/materials',
    manageMaterials,
    upload.single('image'),
    createMaterialHandler
);
router.delete(
    '/api/machines/:machineId/materials/:materialId',
    manageMaterials,
    removeMaterialFromMachineHandler
);
router.post(
    '/api/machines/:machineId/materials/:materialId/use',
    manageMaterials,
    addMaterialUsageHandler
);
router.post(
    '/api/machines/:machineId/materials/:materialId/unuse',
    manageMaterials,
    removeMaterialUsageHandler
);
router.delete('/api/materials/:materialId', manageMaterials, removeMaterial);
router.put(
    '/api/materials/:materialId',
    manageMaterials,
    upload.single('image'),
    updateMaterialHandler
);

export default router;
