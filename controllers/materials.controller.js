import crypto from 'crypto';
import path from 'path';
import { DeleteObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { BUCKET, s3 } from '../config/minio.js';
import {
    createMachine,
    createMaterialForMachine,
    createInventoryItem,
    deleteImage,
    deleteMachine,
    deleteMaterial,
    getImage,
    addMaterialUsage,
    removeMaterialFromMachine,
    removeMaterialUsage,
    replaceMachineMaterial,
    recordInventoryMovement,
    searchMaterialSuggestions,
    searchMachineSuggestions,
    saveImage,
    updateInventoryItem,
    updateMaterial,
    updateMachine
} from '../services/materials/compat.js';

const PUBLIC_ENDPOINT = (process.env.MINIO_PUBLIC_URL || process.env.MINIO_ENDPOINT || '').replace(
    /\/$/,
    ''
);

function buildObjectKey(entityType, originalName) {
    const extension = path
        .extname(originalName)
        .toLowerCase()
        .replace(/[^a-z0-9.]/g, '');
    return `materials/${entityType}s/${Date.now()}-${crypto.randomBytes(6).toString('hex')}${extension}`;
}

function buildPublicUrl(key) {
    return `${PUBLIC_ENDPOINT}/${BUCKET}/${key}`;
}

async function deleteObject(image) {
    if (!image?.object_key) return;
    try {
        await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: image.object_key }));
    } catch (error) {
        console.error('[materials] MinIO delete failed:', error.message);
    }
}

async function deleteObjectKey(objectKey) {
    if (!objectKey) return;
    try {
        await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: objectKey }));
    } catch (error) {
        console.error('[materials] MinIO delete failed:', error.message);
    }
}

function requiredText(value) {
    return typeof value === 'string' && value.trim();
}

function nonNegativeInteger(value, fallback = 0) {
    const parsed = Number.parseInt(value, 10);
    return Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback;
}

function optionalNonNegativeInteger(value) {
    if (value === undefined || value === null || value === '') return null;
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
}

function optionalPositiveInteger(value) {
    if (value === undefined || value === null || value === '') return null;
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function positiveInteger(value) {
    const parsed = Number.parseInt(value, 10);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function positiveIntegerList(value) {
    const values = Array.isArray(value) ? value : String(value || '').split(',');
    return [...new Set(values.map((item) => Number.parseInt(item, 10)).filter((item) => item > 0))];
}

function nonNegativeDecimal(value) {
    if (value === undefined || value === null || value === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function requestUser(req) {
    return Number.parseInt(req.session?.user?.id, 10) || null;
}

const INVENTORY_MANUAL_SOURCE = 'Manual inventory adjustment';
const INVENTORY_MOVEMENT_REASONS = {
    IN: new Set(['RECEIVED']),
    SCRAP: new Set(['DAMAGED', 'EXPIRED'])
};

export async function createInventoryItemHandler(req, res) {
    if (!requiredText(req.body.code) || !requiredText(req.body.name)) {
        return res.status(400).json({ error: 'Material code and name are required.' });
    }
    try {
        const item = await createInventoryItem({
            code: req.body.code.trim(),
            name: req.body.name.trim(),
            englishName: req.body.englishName,
            expiryDate: req.body.expiryDate,
            operatingLifeMonths: optionalPositiveInteger(req.body.operatingLifeMonths),
            model: req.body.model,
            supplier: req.body.supplier,
            minimumStock: nonNegativeInteger(req.body.minimumStock, 2),
            initialStock: nonNegativeInteger(req.body.initialStock),
            unitPrice: nonNegativeDecimal(req.body.unitPrice),
            source: req.body.source,
            remark: req.body.remark,
            createdBy: requestUser(req)
        });
        if (req.file) {
            const objectKey = buildObjectKey('material', req.file.originalname);
            await s3.send(
                new PutObjectCommand({
                    Bucket: BUCKET,
                    Key: objectKey,
                    Body: req.file.buffer,
                    ContentType: req.file.mimetype,
                    ContentDisposition: 'inline'
                })
            );
            await saveImage(item.id, 'material', {
                fileName: req.file.originalname,
                fileUrl: buildPublicUrl(objectKey),
                objectKey
            });
        }
        return res.status(201).json(item);
    } catch (error) {
        if (error.number === 2601 || error.number === 2627) {
            return res.status(409).json({ error: 'This material code already exists.' });
        }
        console.error('[materials] createInventoryItem:', error);
        return res.status(500).json({ error: 'Failed to create inventory item.' });
    }
}

export async function updateInventoryItemHandler(req, res) {
    const materialId = Number.parseInt(req.params.materialId, 10);
    if (!materialId || !requiredText(req.body.code) || !requiredText(req.body.name)) {
        return res.status(400).json({ error: 'materialId, code and name are required.' });
    }
    try {
        const item = await updateInventoryItem(materialId, {
            code: req.body.code.trim(),
            name: req.body.name.trim(),
            englishName: req.body.englishName,
            expiryDate: req.body.expiryDate,
            operatingLifeMonths: optionalPositiveInteger(req.body.operatingLifeMonths),
            model: req.body.model,
            supplier: req.body.supplier,
            unitPrice: nonNegativeDecimal(req.body.unitPrice),
            minimumStock: nonNegativeInteger(req.body.minimumStock, 2),
            remark: req.body.remark
        });
        if (!item) return res.status(404).json({ error: 'Material not found.' });
        if (req.file) {
            const previousImage = await getImage(materialId, 'material');
            const objectKey = buildObjectKey('material', req.file.originalname);
            await s3.send(
                new PutObjectCommand({
                    Bucket: BUCKET,
                    Key: objectKey,
                    Body: req.file.buffer,
                    ContentType: req.file.mimetype,
                    ContentDisposition: 'inline'
                })
            );
            await deleteImage(materialId, 'material');
            await saveImage(materialId, 'material', {
                fileName: req.file.originalname,
                fileUrl: buildPublicUrl(objectKey),
                objectKey
            });
            await deleteObject(previousImage);
        }
        return res.json(item);
    } catch (error) {
        if (error.number === 2601 || error.number === 2627) {
            return res.status(409).json({ error: 'This material code already exists.' });
        }
        console.error('[materials] updateInventoryItem:', error);
        return res.status(500).json({ error: 'Failed to update inventory item.' });
    }
}

export async function recordInventoryMovementHandler(req, res) {
    const materialId = Number.parseInt(req.params.materialId, 10);
    const transactionType = String(req.body.transactionType || '').toUpperCase();
    const quantity = positiveInteger(req.body.quantity);
    const allowedTypes = ['IN', 'SCRAP'];
    const reason = String(req.body.reason || '').trim();
    if (!materialId || !quantity || !allowedTypes.includes(transactionType)) {
        return res
            .status(400)
            .json({ error: 'A material, movement type, and positive quantity are required.' });
    }
    if (!INVENTORY_MOVEMENT_REASONS[transactionType]?.has(reason)) {
        return res.status(400).json({ error: 'Please select a valid reason for inventory adjustment.' });
    }
    try {
        const result = await recordInventoryMovement({
            materialId,
            transactionType,
            quantity,
            unitPrice: transactionType === 'IN' ? nonNegativeDecimal(req.body.unitPrice) : null,
            supplier: req.body.supplier,
            source: INVENTORY_MANUAL_SOURCE,
            machineId: null,
            reason,
            createdBy: requestUser(req)
        });
        if (result.insufficientStock) {
            return res.status(409).json({ error: 'Insufficient material stock.' });
        }
        return res.json(result);
    } catch (error) {
        console.error('[materials] recordInventoryMovement:', error);
        return res.status(500).json({ error: 'Failed to record inventory movement.' });
    }
}

export async function createMachineHandler(req, res) {
    const workshopId = Number.parseInt(req.body.workshopId, 10);
    const teamIds = positiveIntegerList(req.body.responsibleTeamIds);
    if (!workshopId || !teamIds.length || !requiredText(req.body.code) || !requiredText(req.body.name)) {
        return res.status(400).json({ error: 'Machine code, workshop, responsible teams and name are required.' });
    }
    try {
        const machine = await createMachine({
            teamIds,
            workshopId,
            code: req.body.code.trim(),
            name: req.body.name.trim(),
            model: req.body.model,
            manufacturer: req.body.manufacturer,
            storageLocation: req.body.storageLocation,
            description: req.body.description,
            specifications: req.body.specifications,
            status: req.body.status
        });
        let objectKey;
        try {
            if (req.file) {
                objectKey = buildObjectKey('machine', req.file.originalname);
                await s3.send(
                    new PutObjectCommand({
                        Bucket: BUCKET,
                        Key: objectKey,
                        Body: req.file.buffer,
                        ContentType: req.file.mimetype,
                        ContentDisposition: 'inline'
                    })
                );
                await saveImage(machine.id, 'machine', {
                    fileName: req.file.originalname,
                    fileUrl: buildPublicUrl(objectKey),
                    objectKey
                });
            }
        } catch (imageError) {
            if (objectKey) await deleteObjectKey(objectKey);
            await deleteMachine(machine.id);
            throw imageError;
        }
        return res.status(201).json(machine);
    } catch (error) {
        console.error('[materials] createMachine:', error);
        if (error.number === 2627 || error.number === 2601) {
            return res.status(409).json({ error: 'Machine code already exists.' });
        }
        return res.status(500).json({ error: 'Failed to create machine.' });
    }
}

export async function searchMachineSuggestionsHandler(req, res) {
    const keyword = typeof req.query.q === 'string' ? req.query.q.trim() : '';

    const teamId = Number.parseInt(req.query.teamId, 10);
    const workshopId = Number.parseInt(req.query.workshopId, 10);
    const limit = Number.parseInt(req.query.limit, 10);

    try {
        const suggestions = await searchMachineSuggestions({
            q: keyword,
            teamId: Number.isInteger(teamId) && teamId > 0 ? teamId : null,
            workshopId: Number.isInteger(workshopId) && workshopId > 0 ? workshopId : null,
            limit
        });
        return res.json(suggestions);
    } catch (error) {
        console.error('[materials] searchMachineSuggestions:', error);
        return res.status(500).json({ error: 'Failed to search machine suggestions.' });
    }
}

export async function searchMaterialSuggestionsHandler(req, res) {
    const keyword = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const limit = Number.parseInt(req.query.limit, 10);

    try {
        const suggestions = await searchMaterialSuggestions({
            q: keyword,
            limit
        });
        return res.json(suggestions);
    } catch (error) {
        console.error('[materials] searchMaterialSuggestions:', error);
        return res.status(500).json({ error: 'Failed to search material suggestions.' });
    }
}

export async function removeMachine(req, res) {
    const machineId = Number.parseInt(req.params.machineId, 10);
    if (!machineId) return res.status(400).json({ error: 'Invalid machine id.' });
    try {
        const result = await deleteMachine(machineId);
        if (!result.deleted) return res.status(404).json({ error: 'Machine not found.' });
        await Promise.all(result.objectKeys.map(deleteObjectKey));
        return res.json({ success: true });
    } catch (error) {
        console.error('[materials] removeMachine:', error);
        return res.status(500).json({ error: 'Failed to delete machine.' });
    }
}

export async function updateMachineHandler(req, res) {
    const machineId = Number.parseInt(req.params.machineId, 10);
    const teamIds = positiveIntegerList(req.body.responsibleTeamIds);
    if (!machineId || !teamIds.length || !requiredText(req.body.code) || !requiredText(req.body.name)) {
        return res.status(400).json({ error: 'machineId, machine code, responsible teams and name are required.' });
    }
    try {
        const machine = await updateMachine(machineId, {
            teamIds,
            code: req.body.code.trim(),
            name: req.body.name.trim(),
            model: req.body.model,
            manufacturer: req.body.manufacturer,
            storageLocation: req.body.storageLocation,
            description: req.body.description,
            specifications: req.body.specifications,
            status: req.body.status
        });
        if (!machine) return res.status(404).json({ error: 'Machine not found.' });

        if (req.file) {
            const previousImage = await getImage(machineId, 'machine');
            const objectKey = buildObjectKey('machine', req.file.originalname);
            try {
                await s3.send(
                    new PutObjectCommand({
                        Bucket: BUCKET,
                        Key: objectKey,
                        Body: req.file.buffer,
                        ContentType: req.file.mimetype,
                        ContentDisposition: 'inline'
                    })
                );
                await deleteImage(machineId, 'machine');
                await saveImage(machineId, 'machine', {
                    fileName: req.file.originalname,
                    fileUrl: buildPublicUrl(objectKey),
                    objectKey
                });
                await deleteObject(previousImage);
            } catch (imageError) {
                await deleteObjectKey(objectKey);
                throw imageError;
            }
        }
        return res.json(machine);
    } catch (error) {
        console.error('[materials] updateMachine:', error);
        if (error.number === 2627 || error.number === 2601) {
            return res.status(409).json({ error: 'Machine code already exists.' });
        }
        return res.status(500).json({ error: 'Failed to update machine.' });
    }
}

export async function createMaterialHandler(req, res) {
    const machineId = Number.parseInt(req.params.machineId, 10);
    const materialId = Number.parseInt(req.body.materialId, 10);
    if (!machineId || !materialId) {
        return res.status(400).json({ error: 'Select a material from Inventory first.' });
    }
    try {
        const material = await createMaterialForMachine(machineId, {
            materialId,
            name: req.body.name.trim(),
            englishName: req.body.englishName,
            expiryDate: req.body.expiryDate,
            operatingLifeMonths: optionalNonNegativeInteger(req.body.operatingLifeMonths),
            model: req.body.model,
            supplier: req.body.supplier,
            quantityUsed: nonNegativeInteger(req.body.quantityUsed),
            remark: req.body.remark,
            quantityRequired: nonNegativeInteger(req.body.quantityRequired, 1) || 1,
            createdBy: requestUser(req)
        });
        return res.status(201).json(material);
    } catch (error) {
        console.error('[materials] createMaterial:', error);
        if (error.message === 'Selected material was not found in inventory.') {
            return res.status(404).json({ error: error.message });
        }
        if (error.message === 'Insufficient material inventory.') {
            return res.status(409).json({ error: error.message });
        }
        return res.status(500).json({ error: 'Failed to create material.' });
    }
}

export async function removeMaterial(req, res) {
    const materialId = Number.parseInt(req.params.materialId, 10);
    if (!materialId) return res.status(400).json({ error: 'Invalid material id.' });
    try {
        const result = await deleteMaterial(materialId);
        if (result.inUse) {
            return res.status(409).json({ error: 'Material is still assigned to a machine.' });
        }
        if (result.hasHistory) {
            return res.status(409).json({ error: 'Material with inventory history cannot be deleted.' });
        }
        if (!result.deleted) return res.status(404).json({ error: 'Material not found.' });
        await Promise.all(result.objectKeys.map(deleteObjectKey));
        return res.json({ success: true });
    } catch (error) {
        console.error('[materials] removeMaterial:', error);
        return res.status(500).json({ error: 'Failed to delete material.' });
    }
}

export async function updateMaterialHandler(req, res) {
    const materialId = Number.parseInt(req.params.materialId, 10);
    if (!materialId || !requiredText(req.body.name)) {
        return res.status(400).json({ error: 'materialId and name are required.' });
    }
    try {
        const material = await updateMaterial(materialId, {
            name: req.body.name.trim(),
            englishName: req.body.englishName,
            expiryDate: req.body.expiryDate,
            operatingLifeMonths: optionalNonNegativeInteger(req.body.operatingLifeMonths),
            model: req.body.model,
            supplier: req.body.supplier,
            inventory:
                req.body.inventory === undefined
                    ? undefined
                    : nonNegativeInteger(req.body.inventory),
            remark: req.body.remark,
            createdBy: requestUser(req)
        });
        if (!material) return res.status(404).json({ error: 'Material not found.' });
        if (req.file) {
            const previousImage = await getImage(materialId, 'material');
            const objectKey = buildObjectKey('material', req.file.originalname);
            await s3.send(
                new PutObjectCommand({
                    Bucket: BUCKET,
                    Key: objectKey,
                    Body: req.file.buffer,
                    ContentType: req.file.mimetype,
                    ContentDisposition: 'inline'
                })
            );
            await deleteImage(materialId, 'material');
            await saveImage(materialId, 'material', {
                fileName: req.file.originalname,
                fileUrl: buildPublicUrl(objectKey),
                objectKey
            });
            await deleteObject(previousImage);
        }
        return res.json(material);
    } catch (error) {
        console.error('[materials] updateMaterial:', error);
        return res.status(500).json({ error: 'Failed to update material.' });
    }
}

export async function removeMaterialFromMachineHandler(req, res) {
    const machineId = Number.parseInt(req.params.machineId, 10);
    const materialId = Number.parseInt(req.params.materialId, 10);
    if (!machineId || !materialId) {
        return res.status(400).json({ error: 'Invalid machine or material id.' });
    }
    try {
        const result = await removeMaterialFromMachine(machineId, materialId);
        if (!result.removed)
            return res.status(404).json({ error: 'Material assignment not found.' });
        await Promise.all(result.objectKeys.map(deleteObjectKey));
        return res.json({ success: true });
    } catch (error) {
        console.error('[materials] removeMaterialFromMachine:', error);
        return res.status(500).json({ error: 'Failed to remove material from machine.' });
    }
}

export async function addMaterialUsageHandler(req, res) {
    const machineId = Number.parseInt(req.params.machineId, 10);
    const materialId = Number.parseInt(req.params.materialId, 10);
    const quantity = Number.parseInt(req.body.quantity, 10);
    if (!machineId || !materialId || !Number.isInteger(quantity) || quantity < 1) {
        return res.status(400).json({ error: 'A positive quantity is required.' });
    }
    try {
        const result = await addMaterialUsage(machineId, materialId, quantity, requestUser(req));
        if (result.insufficientStock) {
            return res.status(409).json({ error: 'Insufficient material stock.' });
        }
        if (result.notAssigned) {
            return res.status(404).json({ error: 'Material assignment not found.' });
        }
        return res.json(result);
    } catch (error) {
        if (error.code === 'MATERIAL_NOT_ASSIGNED') {
            return res.status(404).json({ error: 'Material assignment not found.' });
        }
        console.error('[materials] addMaterialUsage:', error);
        return res.status(500).json({ error: 'Failed to add material usage.' });
    }
}

export async function removeMaterialUsageHandler(req, res) {
    const machineId = Number.parseInt(req.params.machineId, 10);
    const materialId = Number.parseInt(req.params.materialId, 10);
    const quantity = Number.parseInt(req.body.quantity, 10);
    if (!machineId || !materialId || !Number.isInteger(quantity) || quantity < 1) {
        return res.status(400).json({ error: 'A positive quantity is required.' });
    }
    try {
        const result = await removeMaterialUsage(machineId, materialId, quantity, requestUser(req));
        if (result.insufficientUsage) {
            return res.status(409).json({ error: 'Cannot return more material than is installed on this machine.' });
        }
        if (result.notFound) return res.status(404).json({ error: 'Material not found.' });
        return res.json(result);
    } catch (error) {
        if (error.code === 'INSUFFICIENT_INSTALLED') {
            return res.status(409).json({ error: error.message });
        }
        console.error('[materials] removeMaterialUsage:', error);
        return res.status(500).json({ error: 'Failed to return material to stock.' });
    }
}

export async function replaceMachineMaterialHandler(req, res) {
    const machineId = Number.parseInt(req.params.machineId, 10);
    const materialId = Number.parseInt(req.params.materialId, 10);
    const quantity = Number.parseInt(req.body.quantity, 10);
    if (!machineId || !materialId || !Number.isInteger(quantity) || quantity < 1) {
        return res.status(400).json({ error: 'A positive quantity is required.' });
    }
    try {
        const result = await replaceMachineMaterial(machineId, materialId, quantity, requestUser(req));
        if (result.notFound) return res.status(404).json({ error: 'Material assignment not found.' });
        return res.json(result);
    } catch (error) {
        if (error.code === 'INSUFFICIENT_INSTALLED') {
            return res.status(409).json({ error: 'Cannot replace more material than is installed on this machine.' });
        }
        console.error('[materials] replaceMachineMaterial:', error);
        return res.status(500).json({ error: 'Failed to record the maintenance replacement.' });
    }
}

export async function uploadImage(req, res) {
    const entityType = req.params.entityType;
    const entityId = Number.parseInt(req.params.entityId, 10);
    if (!['machine', 'material'].includes(entityType) || !entityId) {
        return res.status(400).json({ error: 'Invalid Materials image target.' });
    }
    if (!req.file || !req.file.mimetype.startsWith('image/')) {
        return res.status(400).json({ error: 'An image file is required.' });
    }

    const objectKey = buildObjectKey(entityType, req.file.originalname);
    try {
        await s3.send(
            new PutObjectCommand({
                Bucket: BUCKET,
                Key: objectKey,
                Body: req.file.buffer,
                ContentType: req.file.mimetype,
                ContentDisposition: 'inline'
            })
        );

        const previousImage = await getImage(entityId, entityType);
        await deleteImage(entityId, entityType);
        const image = await saveImage(entityId, entityType, {
            fileName: req.file.originalname,
            fileUrl: buildPublicUrl(objectKey),
            objectKey
        });
        await deleteObject(previousImage);
        return res.json(image);
    } catch (error) {
        console.error('[materials] uploadImage:', error);
        return res.status(500).json({ error: 'Materials image upload failed.' });
    }
}

export async function removeImage(req, res) {
    const entityType = req.params.entityType;
    const entityId = Number.parseInt(req.params.entityId, 10);
    if (!['machine', 'material'].includes(entityType) || !entityId) {
        return res.status(400).json({ error: 'Invalid Materials image target.' });
    }
    try {
        const images = await deleteImage(entityId, entityType);
        await Promise.all(images.map(deleteObject));
        return res.json({ success: true });
    } catch (error) {
        console.error('[materials] removeImage:', error);
        return res.status(500).json({ error: 'Materials image deletion failed.' });
    }
}
