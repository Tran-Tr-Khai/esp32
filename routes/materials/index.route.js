import express from 'express';
import multer from 'multer';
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
    replaceMachineMaterialHandler,
    searchMaterialSuggestionsHandler,
    searchMachineSuggestionsHandler,
    updateMaterialHandler,
    updateInventoryItemHandler,
    updateMachineHandler,
    uploadImage
} from '../../controllers/materials.controller.js';
import { authenticate, authorize } from '../../middlewares/middleware.js';
import {
    getInventoryHistory,
    getInventorySummary,
    getMachineDetail,
    getMachinesByWorkshop,
    getTeams,
    getWorkshop,
    getWorkshops
} from '../../services/materials/compat.js';

const router = express.Router();
router.use(authenticate);
const imageUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (_req, file, done) => {
        if (['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(file.mimetype)) return done(null, true);
        return done(new Error('Only JPEG, PNG, GIF and WebP images are allowed.'));
    }
});
const upload = { single: (field) => (req, res, next) => imageUpload.single(field)(req, res, (error) =>
    error ? res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: error.message }) : next()
) };

router.get('/', async (_req, res) => {
    try {
        const workshops = await getWorkshops();
        const totalMachines = workshops.reduce((total, workshop) => total + Number(workshop.machine_count || 0), 0);
        res.render('materials/index', {
            title: 'Materials',
            materialsPage: true,
            materialsOverview: true,
            workshops,
            totalMachines,
            workshopMachineChart: {
                labels: workshops.map((workshop) => workshop.code),
                data: workshops.map((workshop) => Number(workshop.machine_count || 0))
            },
            breadcrumbs: [{ name: 'Home', url: '/materials' }]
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

router.get('/workshop/:workshopId', async (req, res) => {
    const workshopId = Number.parseInt(req.params.workshopId, 10);
    const teamId = Number.parseInt(req.query.team, 10);
    const keyword = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    try {
        const workshop = await getWorkshop(workshopId);
        if (!workshop)
            return res.status(404).render('error', { message: 'Materials workshop not found.' });
        const teams = await getTeams();
        const teamFilter = Number.isInteger(teamId) && teamId > 0 ? teamId : null;
        const [machines, machineOptions] = await Promise.all([
            getMachinesByWorkshop(workshopId, { teamId: teamFilter, keyword }),
            getMachinesByWorkshop(workshopId)
        ]);
        res.render('materials/index', {
            title: `Materials - ${workshop.name}`,
            materialsPage: true,
            teams,
            workshop,
            selectedTeamId: teamFilter,
            machineSearch: keyword,
            machines,
            machineOptions,
            breadcrumbs: [
                { name: 'Home', url: '/materials' },
                { name: workshop.name, url: `/materials/workshop/${workshop.id}` }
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
        const teams = await getTeams();
        res.render('materials/index', {
            title: `Materials - ${machine.name}`,
            materialsPage: true,
            detail,
            teams,
            breadcrumbs: [
                { name: 'Home', url: '/materials' },
                {
                    name: machine.workshop_name,
                    url: `/materials/workshop/${machine.workshop_id}`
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
router.post('/api/inventory/items', manageMaterials, upload.single('image'), async (req, res, next) => {
    try {
        return createInventoryItemHandler(req, res);
    } catch (error) {
        return next(error);
    }
});
router.put('/api/inventory/items/:materialId', manageMaterials, upload.single('image'), async (req, res, next) => {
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
    '/api/machines/:machineId/materials/:materialId/install',
    manageMaterials,
    addMaterialUsageHandler
);
router.post(
    '/api/machines/:machineId/materials/:materialId/return',
    manageMaterials,
    removeMaterialUsageHandler
);
router.post(
    '/api/machines/:machineId/materials/:materialId/replace',
    manageMaterials,
    replaceMachineMaterialHandler
);
router.delete('/api/materials/:materialId', manageMaterials, removeMaterial);
router.put(
    '/api/materials/:materialId',
    manageMaterials,
    upload.single('image'),
    updateMaterialHandler
);

export default router;
