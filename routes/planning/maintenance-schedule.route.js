import express from 'express';
import bcrypt from 'bcrypt';
import * as maintenanceSchedule from '../../models/planning/maintenance-schedule.model.js';
import { todayInVietnam } from '../../utils/postgres.js';
import { findAccountById } from '../../models/account.model.js';

const router = express.Router();
const OCCURRENCE_STATUSES = new Set(['scheduled', 'in_progress', 'completed', 'skipped']);
/** Gửi lỗi kiểm tra dữ liệu với mã HTTP 400. */
function validationError(res, message) {
    return res.status(400).json({ success: false, message });
}

/** Kiểm tra giá trị có phải ngày hợp lệ theo định dạng YYYY-MM-DD. */
function isDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Chuẩn hóa dữ liệu kế hoạch nhận từ request body. */
function readPlan(body = {}) {
    const steps = Array.isArray(body.steps) ? body.steps.map((step) => ({ id: String(step.id || ''), title: String(step.title || '').trim() })).filter((step) => step.title) : [];
    return {
        machineId: body.machineId == null || body.machineId === '' ? null : Number(body.machineId),
        name: String(body.name || '').trim(),
        teamId: Number(body.teamId),
        assigneeName: String(body.assigneeName || '').trim(),
        repeatWeeks: Number(body.repeatWeeks || 1),
        startWeek: body.startWeek || '',
        endWeek: body.endWeek || null,
        isActive: body.isActive !== false,
        steps
    };
}

/** Kiểm tra thiết bị, phân công, chu kỳ và checklist của kế hoạch. */
async function validatePlan(input, res) {
    if (input.machineId !== null) {
        if (!Number.isInteger(input.machineId) || input.machineId < 1 ||
            !(await maintenanceSchedule.machineExists(input.machineId))) {
            return validationError(res, 'Choose an active equipment item.');
        }
    }
    if (!input.name) return validationError(res, 'Plan name is required.');
    if (!Number.isInteger(input.teamId) || input.teamId < 1) {
        return validationError(res, 'Choose a maintenance team.');
    }
    const teamExists = await maintenanceSchedule.teamExists(input.teamId);
    if (!teamExists) {
        return validationError(res, 'Choose a maintenance team.');
    }
    if (input.assigneeName.length > 180) return validationError(res, 'Responsible person name must be 180 characters or less.');
    input.assigneeId = input.assigneeName ? `name:${input.assigneeName}` : null;
    if (!Number.isInteger(input.repeatWeeks) || input.repeatWeeks < 1 || input.repeatWeeks > 365) return validationError(res, 'Repeat interval must be from 1 to 365 weeks.');
    const isWeek = (value) => isDate(value) && new Date(`${value}T00:00:00Z`).getUTCDay() === 1;
    if (!isWeek(input.startWeek) || (input.endWeek && !isWeek(input.endWeek))) return validationError(res, 'Choose valid ISO weeks.');
    if (input.endWeek && input.endWeek < input.startWeek) return validationError(res, 'The final week must not precede the first week.');
    if (input.steps.some((step) => step.id && !/^\d+$/.test(step.id)) || new Set(input.steps.filter((step) => step.id).map((step) => step.id)).size !== input.steps.filter((step) => step.id).length) {
        return validationError(res, 'Invalid checklist item.');
    }
    if (input.steps.some((step) => step.title.length > 240)) return validationError(res, 'Checklist items must be 240 characters or less.');
    if (input.steps.length > 60) {
        return validationError(res, 'Add at most 60 checklist items.');
    }
    return null;
}

/** Lấy danh sách kế hoạch từ PostgreSQL. */
router.get('/plans', async (_req, res, next) => {
    try {
        return res.json({ success: true, plans: await maintenanceSchedule.listPlans() });
    } catch (error) {
        return next(error);
    }
});

/** Lấy chi tiết một kế hoạch cùng checklist chuẩn. */
router.get('/plans/:id', async (req, res, next) => {
    if (!/^\d+$/.test(String(req.params.id))) return res.status(404).json({ success: false, message: 'Plan not found.' });
    try {
        const plan = await maintenanceSchedule.getPlan(req.params.id);
        return plan
            ? res.json({ success: true, plan })
            : res.status(404).json({ success: false, message: 'Plan not found.' });
    } catch (error) {
        return next(error);
    }
});

/** Kiểm tra và tạo kế hoạch bảo trì định kỳ cùng checklist chuẩn. */
router.post('/plans', async (req, res, next) => {
    const input = readPlan(req.body);
    const invalid = await validatePlan(input, res);
    if (invalid) return invalid;
    try {
        const plan = await maintenanceSchedule.savePlan(input, req.user.id);
        await maintenanceSchedule.ensureOccurrencesBetween(input.startWeek, input.startWeek, req.user.id);
        return res.status(201).json({ success: true, plan });
    } catch (error) {
        return next(error);
    }
});

/** Add a one-off job to the existing plan in the selected week. */
router.post('/plans/:id/occurrences', async (req, res, next) => {
    if (!/^\d+$/.test(String(req.params.id))) return res.status(404).json({ success: false, message: 'Plan not found.' });
    const selectedWeek = String(req.body?.weekStart || '');
    if (!isDate(selectedWeek) || new Date(`${selectedWeek}T00:00:00Z`).getUTCDay() !== 1) {
        return validationError(res, 'Choose a valid ISO week.');
    }
    try {
        const job = await maintenanceSchedule.addManualOccurrence(req.params.id, selectedWeek, req.user.id);
        return job ? res.status(201).json({ success: true, occurrence: job })
            : res.status(404).json({ success: false, message: 'Plan not found.' });
    } catch (error) {
        if (error.code === 'WEEK_EXISTS') return res.status(409).json({ success: false, message: error.message });
        if (error.code === 'INVALID_INPUT') return validationError(res, error.message);
        return next(error);
    }
});

/** Xác nhận mật khẩu cấp 2 rồi xóa plan cùng dữ liệu và ảnh liên quan. */
router.delete('/plans/:id', async (req, res, next) => {
    if (!/^\d+$/.test(String(req.params.id))) return res.status(404).json({ success: false, message: 'Plan not found.' });
    const origin = req.get('origin');
    if (origin) {
        try {
            if (new URL(origin).host !== req.get('host')) return res.status(403).json({ success: false, message: 'Cross-site request rejected.' });
        } catch {
            return res.status(403).json({ success: false, message: 'Cross-site request rejected.' });
        }
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!password) return validationError(res, 'Secondary password is required.');
    try {
        const account = await findAccountById(req.user.id);
        if (!account?.is_active || !account.secondary_password_hash || !(await bcrypt.compare(password, account.secondary_password_hash))) {
            return res.status(403).json({ success: false, message: 'Invalid secondary password or secondary authentication is not configured.' });
        }
        const deleted = await maintenanceSchedule.deletePlan(req.params.id);
        return deleted ? res.json({ success: true }) : res.status(404).json({ success: false, message: 'Plan not found.' });
    } catch (error) {
        console.error('[planning] Plan deletion failed:', error.message);
        return res.status(500).json({ success: false, message: 'Could not delete the plan. Please try again.' });
    }
});

/** Cập nhật kế hoạch và tạo lại lịch theo chu kỳ mới. */
router.patch('/plans/:id', async (req, res, next) => {
    if (!/^\d+$/.test(String(req.params.id))) return res.status(404).json({ success: false, message: 'Plan not found.' });
    const input = readPlan(req.body);
    const invalid = await validatePlan(input, res);
    if (invalid) return invalid;
    try {
        const plan = await maintenanceSchedule.savePlan(input, req.user.id, req.params.id);
        if (!plan) return res.status(404).json({ success: false, message: 'Plan not found.' });
        await maintenanceSchedule.ensureOccurrencesBetween(input.startWeek, input.startWeek, req.user.id);
        return res.json({ success: true, plan });
    } catch (error) {
        if (error.code === 'INVALID_INPUT') return validationError(res, error.message);
        return next(error);
    }
});

/** List jobs for a range of ISO weeks. */
router.get('/occurrences', async (req, res, next) => {
    const startWeek = String(req.query.startWeek || maintenanceSchedule.weekStart(todayInVietnam()));
    const endWeek = String(req.query.endWeek || startWeek);
    const isWeek = (value) => isDate(value) && new Date(`${value}T00:00:00Z`).getUTCDay() === 1;
    if (!isWeek(startWeek) || !isWeek(endWeek) || endWeek < startWeek) return validationError(res, 'Choose a valid week range.');
    const teamId = /^\d+$/.test(String(req.query.team || '')) ? Number(req.query.team) : null;
    const status = String(req.query.status || '');
    if (status && !['scheduled', 'in_progress', 'completed', 'skipped', 'overdue'].includes(status)) return validationError(res, 'Choose a valid status.');
    try {
        const today = todayInVietnam();
        await maintenanceSchedule.ensureOccurrencesBetween(startWeek, endWeek, req.user.id);
        const occurrences = await maintenanceSchedule.listOccurrences(startWeek, endWeek, today, { teamId, status });
        return res.json({ success: true, occurrences, startWeek, endWeek });
    } catch (error) { return next(error); }
});

/** Lưu trạng thái công việc và kết quả checklist, số đo hoặc lý do bỏ qua. */
router.patch('/occurrences/:id', async (req, res, next) => {
    if (!/^\d+$/.test(String(req.params.id))) return res.status(404).json({ success: false, message: 'Maintenance visit not found.' });
    const status = String(req.body?.status || 'in_progress');
    if (!OCCURRENCE_STATUSES.has(status)) return validationError(res, 'Choose a valid visit status.');
    try {
        const saved = await maintenanceSchedule.saveOccurrence(req.params.id, {
            status,
            skipReason: String(req.body?.skipReason || '').trim(),
            lateCompletion: req.body?.lateCompletion === true
        }, req.user.id, { today: todayInVietnam() });
        return saved
            ? res.json({ success: true, occurrence: saved })
            : res.status(404).json({ success: false, message: 'Maintenance visit not found.' });
    } catch (error) {
        if (error.code === 'INVALID_INPUT') return validationError(res, error.message);
        return next(error);
    }
});

export default router;
