import express from 'express';
import { getAssignedPlans } from '../../services/erpmro/data-source.js';
import { getMaintenanceWorkflowData } from '../../services/erpmro/workflow-data-source.js';
import { saveChecklistStep } from '../../services/erpmro/work-order-store.js';
import { readWorkOrderImage } from '../../services/erpmro/work-order-image.js';
import { sendApiError } from './api-response.js';

const router = express.Router();
router.use(express.urlencoded({ extended: false }));

function machinePlanUrl(order) {
    if (!order.plan_id || !order.scheduled_for)
        return `/maintenance/machines/${order.machine_id}#repairs`;
    const date = order.scheduled_for;
    return `/maintenance/machines/${order.machine_id}?pmMonth=${date.slice(0, 7)}#plans`;
}

router.post(
    [
        '/machines/:machineId/plans/:planId/occurrences/:date/steps/:stepId',
        '/machines/:machineId/work-orders/:id/steps/:stepId'
    ],
    async (req, res) => {
        const json = req.get('accept')?.includes('application/json');
        try {
            const data = await getMaintenanceWorkflowData();
            const { machineId, planId } = req.params;
            const plan = planId && getAssignedPlans(data, Number(machineId)).find(
                (item) => String(item.id) === planId
            );
            if (planId && !plan) {
                const message = 'Không tìm thấy lượt PM hoặc mục checklist.';
                return json ? res.status(404).json({ error: message }) : res.status(404).send(message);
            }
            const { order, step } = await saveChecklistStep(
                req.params, plan, req.body, data, req.user?.username || 'demo'
            );
            if (!json) return res.redirect(303, machinePlanUrl(order));
            return res.json({
                result: step.result,
                note: step.note,
                completed: order.status === 'completed'
            });
        } catch (error) {
            if (json) return sendApiError(res, error, 'Không thể lưu checklist.');
            return res.status(error.status || 500).send(error.status ? error.message : 'Không thể lưu checklist.');
        }
    }
);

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
