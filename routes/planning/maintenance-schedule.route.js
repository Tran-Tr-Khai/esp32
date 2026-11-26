import express from 'express';
import crypto from 'crypto';
import multer from 'multer';
import path from 'path';
import { DeleteObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { BUCKET, s3 } from '../../config/minio.js';
import * as maintenanceSchedule from '../../models/planning/maintenance-schedule.model.js';
import {
    MAX_CHECKLIST_EVIDENCE_SIZE_BYTES
} from '../../models/planning/maintenance-schedule.constants.js';
import { dateRangeForPeriod } from '../../models/planning/maintenance-schedule.model.js';
import { todayInVietnam } from '../../utils/postgres.js';

const router = express.Router();
const FREQUENCIES = new Set(['daily', 'weekly', 'monthly', 'quarterly', 'semiannual', 'annual']);
const OCCURRENCE_STATUSES = new Set(['scheduled', 'in_progress', 'completed', 'skipped']);
const STEP_RESULTS = new Set(['pending', 'pass', 'fail', 'na']);
const EVIDENCE_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const EVIDENCE_IMAGE_EXTENSIONS = new Map([
    ['image/jpeg', '.jpg'],
    ['image/png', '.png'],
    ['image/webp', '.webp']
]);
const PUBLIC_ENDPOINT = (process.env.MINIO_PUBLIC_URL || process.env.MINIO_ENDPOINT || '').replace(/\/$/, '');
const evidenceUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_CHECKLIST_EVIDENCE_SIZE_BYTES },
    fileFilter: (_req, file, callback) => callback(
        EVIDENCE_IMAGE_TYPES.has(file.mimetype) ? null : new Error('Only JPEG, PNG and WebP photos are allowed.'),
        EVIDENCE_IMAGE_TYPES.has(file.mimetype)
    )
});

/** Chuyển lỗi upload ảnh thành phản hồi HTTP rõ ràng. */
function receiveEvidenceImage(req, res, next) {
    evidenceUpload.single('image')(req, res, (error) => {
        if (!error) return next();
        const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
        return res.status(status).json({ success: false, message: error.message });
    });
}

/** Tạo object key ngẫu nhiên để lưu ảnh checklist trong MinIO. */
function evidenceObjectKey(jobId, stepId, contentType) {
    const extension = EVIDENCE_IMAGE_EXTENSIONS.get(contentType) || '.img';
    return `maintenance/checklist-evidence/${jobId}/${stepId}/${Date.now()}-${crypto.randomBytes(8).toString('hex')}${extension}`;
}

/** Kiểm tra chữ ký nhị phân để không nhận tệp khác ảnh chỉ khai MIME ảnh. */
function hasValidImageSignature(buffer, contentType) {
    if (contentType === 'image/jpeg') return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    if (contentType === 'image/png') return buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    return contentType === 'image/webp'
        && buffer.length >= 12
        && buffer.toString('ascii', 0, 4) === 'RIFF'
        && buffer.toString('ascii', 8, 12) === 'WEBP';
}

/** Xóa ảnh checklist khỏi MinIO sau khi metadata đã được gỡ. */
async function deleteEvidenceObject(objectKey) {
    if (!objectKey) return;
    try {
        await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: objectKey }));
    } catch (error) {
        console.error('[planning] MinIO evidence delete failed:', error.message);
    }
}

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
    const steps = Array.isArray(body.steps) ? body.steps.map((step) => ({
        title: String(step.title || '').trim(),
        instruction: String(step.instruction || '').trim(),
        isRequired: step.isRequired !== false,
        responseType: String(step.responseType || 'check'),
        unit: String(step.unit || '').trim()
    })).filter((step) => step.title) : [];
    return {
        machineId: Number(body.machineId),
        name: String(body.name || '').trim(),
        teamId: Number(body.teamId),
        assigneeName: String(body.assigneeName || '').trim(),
        frequency: String(body.frequency || 'monthly'),
        intervalCount: Number(body.intervalCount || 1),
        startDate: body.startDate || '',
        endDate: body.endDate || null,
        instructions: String(body.instructions || '').trim(),
        isActive: body.isActive !== false,
        steps
    };
}

/** Kiểm tra thiết bị, phân công, chu kỳ và checklist của kế hoạch. */
async function validatePlan(input, res) {
    if (!Number.isInteger(input.machineId) || input.machineId < 1) {
        return validationError(res, 'Choose an active equipment item.');
    }
    const machineExists = await maintenanceSchedule.machineExists(input.machineId);
    if (!machineExists) {
        return validationError(res, 'Choose an active equipment item.');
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
    if (!FREQUENCIES.has(input.frequency)) return validationError(res, 'Choose a valid recurrence.');
    if (!Number.isInteger(input.intervalCount) || input.intervalCount < 1 || input.intervalCount > 365) {
        return validationError(res, 'Repeat interval must be from 1 to 365.');
    }
    if (!isDate(input.startDate) || (input.endDate && !isDate(input.endDate))) {
        return validationError(res, 'Schedule dates must use YYYY-MM-DD format.');
    }
    if (input.endDate && input.endDate < input.startDate) {
        return validationError(res, 'End date must be on or after the first due date.');
    }
    if (!input.steps.length || input.steps.length > 60) {
        return validationError(res, 'Add between 1 and 60 checklist items.');
    }
    if (input.steps.some((step) => !['check', 'measurement'].includes(step.responseType))) {
        return validationError(res, 'Choose a valid checklist item type.');
    }
    if (input.steps.some((step) => step.responseType === 'measurement' && !step.unit)) {
        return validationError(res, 'Add a unit for every measurement item.');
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
        await maintenanceSchedule.ensureOccurrencesBetween(input.startDate, input.startDate, req.user.id);
        return res.status(201).json({ success: true, plan });
    } catch (error) {
        return next(error);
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
        await maintenanceSchedule.ensureOccurrencesBetween(input.startDate, input.startDate, req.user.id);
        return res.json({ success: true, plan });
    } catch (error) {
        return next(error);
    }
});

/** Tải ảnh bằng chứng cho một mục checklist cụ thể của công việc bảo trì. */
router.post('/occurrences/:id/checklist-items/:stepId/evidence', receiveEvidenceImage, async (req, res, next) => {
    const { id: jobId, stepId } = req.params;
    if (!/^\d+$/.test(jobId) || !/^\d+$/.test(stepId)) {
        return res.status(404).json({ success: false, message: 'Checklist item not found.' });
    }
    if (!req.file) return validationError(res, 'Choose a photo to upload.');
    if (req.file.size < 1) return validationError(res, 'The selected photo is empty.');
    if (!hasValidImageSignature(req.file.buffer, req.file.mimetype)) {
        return validationError(res, 'The selected file is not a valid JPEG, PNG or WebP image.');
    }

    const fileName = path.posix.basename(String(req.file.originalname || 'photo').replace(/\\/g, '/'))
        .replace(/[\u0000-\u001f]/g, '').slice(0, 255) || 'photo';
    const objectKey = evidenceObjectKey(jobId, stepId, req.file.mimetype);
    const evidenceInput = {
        fileName,
        fileUrl: `${PUBLIC_ENDPOINT}/${BUCKET}/${objectKey}`,
        objectKey,
        contentType: req.file.mimetype,
        fileSize: req.file.size
    };
    let uploaded = false;
    try {
        await s3.send(new PutObjectCommand({
            Bucket: BUCKET,
            Key: objectKey,
            Body: req.file.buffer,
            ContentType: req.file.mimetype,
            ContentDisposition: 'inline'
        }));
        uploaded = true;

        const lateCompletion = req.body?.lateCompletion === 'true';
        const editOptions = { lateCompletion, today: todayInVietnam() };
        const evidence = await maintenanceSchedule.addChecklistEvidence(jobId, stepId, evidenceInput, req.user.id, editOptions);
        if (!evidence) {
            await deleteEvidenceObject(objectKey);
            return res.status(404).json({ success: false, message: 'Checklist item not found.' });
        }
        return res.status(201).json({ success: true, evidence });
    } catch (error) {
        if (uploaded) await deleteEvidenceObject(objectKey);
        if (error.code === 'EVIDENCE_LIMIT') {
            return res.status(409).json({ success: false, message: error.message });
        }
        if (error.code === 'INVALID_INPUT') return validationError(res, error.message);
        return next(error);
    }
});

/** Gỡ ảnh bằng chứng khỏi một mục checklist và xóa object tương ứng khỏi MinIO. */
router.delete('/occurrences/:id/checklist-items/:stepId/evidence/:evidenceId', async (req, res, next) => {
    const { id: jobId, stepId, evidenceId } = req.params;
    if (![jobId, stepId, evidenceId].every((value) => /^\d+$/.test(value))) {
        return res.status(404).json({ success: false, message: 'Checklist photo not found.' });
    }
    try {
        const editOptions = {
            lateCompletion: req.body?.lateCompletion === true,
            today: todayInVietnam()
        };
        const objectKey = await maintenanceSchedule.deleteChecklistEvidence(jobId, stepId, evidenceId, editOptions);
        if (!objectKey) return res.status(404).json({ success: false, message: 'Checklist photo not found.' });
        await deleteEvidenceObject(objectKey);
        return res.json({ success: true });
    } catch (error) {
        if (error.code === 'INVALID_INPUT') return validationError(res, error.message);
        return next(error);
    }
});

/** Lấy công việc theo ngày/kỳ, đồng thời tạo các công việc đến hạn còn thiếu. */
router.get('/occurrences', async (req, res, next) => {
    const selectedDate = req.query.date || todayInVietnam();
    if (!isDate(selectedDate)) return validationError(res, 'Choose a valid date.');
    const period = ['day', 'week', 'month'].includes(String(req.query.period || ''))
        ? String(req.query.period)
        : 'day';
    const { startDate, endDate } = dateRangeForPeriod(selectedDate, period);
    const teamId = /^\d+$/.test(String(req.query.team || '')) ? Number(req.query.team) : null;
    const status = String(req.query.status || '');
    if (status && !['scheduled', 'in_progress', 'completed', 'skipped', 'overdue'].includes(status)) {
        return validationError(res, 'Choose a valid status.');
    }
    try {
        const today = todayInVietnam();
        const generationStart = dateOffset(today, -30);
        const generationEnd = dateOffset(today, 60);
        await maintenanceSchedule.ensureOccurrencesBetween(generationStart, generationEnd, req.user.id);
        if (startDate < generationStart || endDate > generationEnd) {
            await maintenanceSchedule.ensureOccurrencesBetween(startDate, endDate, req.user.id);
        }
        const occurrences = await maintenanceSchedule.listOccurrences(startDate, endDate, today, { teamId, status });
        return res.json({ success: true, occurrences, selectedDate, period, startDate, endDate, today });
    } catch (error) {
        return next(error);
    }
});

/** Lưu trạng thái công việc và kết quả checklist, số đo hoặc lý do bỏ qua. */
router.patch('/occurrences/:id', async (req, res, next) => {
    if (!/^\d+$/.test(String(req.params.id))) return res.status(404).json({ success: false, message: 'Maintenance visit not found.' });
    const status = String(req.body?.status || 'in_progress');
    if (!OCCURRENCE_STATUSES.has(status)) return validationError(res, 'Choose a valid visit status.');
    const steps = Array.isArray(req.body?.steps) ? req.body.steps.map((step) => {
        const value = step.measuredValue;
        const measuredValue = value == null || value === '' ? null : Number(value);
        return {
            id: String(step.id || ''),
            result: String(step.result || 'pending'),
            measuredValue,
            note: String(step.note || '').trim()
        };
    }) : [];
    if (steps.some((step) => !/^\d+$/.test(step.id) || !STEP_RESULTS.has(step.result)
        || (step.measuredValue != null && !Number.isFinite(step.measuredValue)))) {
        return validationError(res, 'Review the checklist values and try again.');
    }
    try {
        const saved = await maintenanceSchedule.saveOccurrence(req.params.id, {
            status,
            skipReason: String(req.body?.skipReason || '').trim(),
            steps,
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

/** Cộng hoặc trừ ngày trên chuỗi ngày ISO. */
function dateOffset(value, offset) {
    const date = new Date(`${value}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
}

export default router;
