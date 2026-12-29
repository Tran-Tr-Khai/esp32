import { machineChecklistStatus } from '../../services/erpmro/plan-view.js';
import express from 'express';
import { getAssignedPlans } from '../../services/erpmro/data-source.js';
import { getMaintenanceWorkflowData } from '../../services/erpmro/workflow-data-source.js';
import { saveChecklistStep } from '../../services/erpmro/work-order-store.js';
import {
    readWorkOrderImage,
    removeWorkOrderImage,
    saveWorkOrderStepImage
} from '../../services/erpmro/work-order-image.js';
import { sendApiError } from './api-response.js';
import { receiveImage } from './image-upload.js';

const router = express.Router();
router.use(express.urlencoded({ extended: false }));

function machinePlanUrl(order) {
    if (!order.plan_id || !order.scheduled_for)
        return `/maintenance/machines/${order.machine_id}#repairs`;
    const date = order.scheduled_for;
    return '/maintenance/plan/checklist?month=' + date.slice(0, 7) + '&date=' + date;
}

router.post(
    [
        '/machines/:machineId/plans/:planId/occurrences/:date/steps/:stepId',
        '/machines/:machineId/work-orders/:id/steps/:stepId'
    ],
    receiveImage('photo'),
    async (req, res) => {
        const json = req.get('accept')?.includes('application/json');
        let photoFilename = null;
        let checklistSaved = false;
        try {
            const data = await getMaintenanceWorkflowData();
            const { machineId, planId } = req.params;
            const plan =
                planId &&
                getAssignedPlans(data, Number(machineId)).find(
                    (item) => String(item.id) === planId
                );
            if (planId && !plan) {
                const message = 'Không tìm thấy lượt PM hoặc mục checklist.';
                return json
                    ? res.status(404).json({ error: message })
                    : res.status(404).send(message);
            }
            if (req.file) {
                photoFilename = await saveWorkOrderStepImage(
                    req.file.buffer,
                    req.params.machineId,
                    req.params.stepId
                );
            }
            const { order, step, previousPhotoFilename } = await saveChecklistStep(
                req.params,
                plan,
                { ...req.body, photoFilename },
                data,
                req.user?.username || 'demo'
            );
            checklistSaved = true;
            if (previousPhotoFilename && previousPhotoFilename !== step.photo_filename) {
                await removeWorkOrderImage(previousPhotoFilename).catch(() => {});
            }
            if (!json) return res.redirect(303, machinePlanUrl(order));
            return res.json({
                result: step.result,
                machineStatus: machineChecklistStatus(
                    ['completed', 'verified', 'closed'].includes(order.status),
                    order.completed_at || step.performed_at,
                    order.scheduled_for,
                    data.meta.asOfLocalDate
                ),
                note: step.note,
                performedByName: step.performed_by_name,
                photoUrl: step.photo_filename
                    ? `/maintenance/work-order-step-photos/${step.photo_filename}`
                    : null,
                completed: order.status === 'completed'
            });
        } catch (error) {
            if (photoFilename && !checklistSaved)
                await removeWorkOrderImage(photoFilename).catch(() => {});
            if (json) return sendApiError(res, error, 'Không thể lưu checklist.');
            return res
                .status(error.status || 500)
                .send(error.status ? error.message : 'Không thể lưu checklist.');
        }
    }
);

router.get('/work-order-step-photos/:filename', async (req, res, next) => {
    try {
        const image = await readWorkOrderImage(
            req.params.filename,
            req.query.size === 'thumb' ? 'thumb' : 'preview'
        );
        if (!image) return res.sendStatus(404);
        return res
            .type('webp')
            .set({
                'Cache-Control': 'private, max-age=300',
                'X-Content-Type-Options': 'nosniff'
            })
            .send(image);
    } catch (error) {
        return next(error);
    }
});

router.get('/machines/:machineId/work-orders/:id/photos/:index', async (req, res, next) => {
    try {
        const data = await getMaintenanceWorkflowData();
        const order = data.maintenance_work_orders.find(
            (item) =>
                String(item.id) === req.params.id &&
                String(item.machine_id) === req.params.machineId
        );
        const index = Number(req.params.index);
        const filename = Number.isInteger(index) && index >= 0 ? order?.photo_files?.[index] : null;
        const image =
            filename &&
            (await readWorkOrderImage(filename, req.query.size === 'thumb' ? 'thumb' : 'preview'));
        if (!image) return res.sendStatus(404);
        return res
            .type('webp')
            .set({
                'Cache-Control': 'private, max-age=300',
                'X-Content-Type-Options': 'nosniff'
            })
            .send(image);
    } catch (error) {
        return next(error);
    }
});

export default router;
