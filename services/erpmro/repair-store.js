import { createDomainError } from './domain-error.js';
import { isValidIsoDate, isValidLocalDateTime } from './date-utils.js';
import { createManualRepairRecord, getRepairRecords } from '../../models/erpmro/repair.model.js';

const text = (value, max = 1000) =>
    String(value ?? '')
        .trim()
        .slice(0, max);

export async function readCreatedRepairs() {
    return getRepairRecords();
}
export function validateRepairDraft(input, data, machineId) {
    const machine = data.assets_machines.find((item) => String(item.id) === String(machineId));
    if (!machine) throw createDomainError('Không tìm thấy thiết bị.', 404);
    const incidentDate = text(input.incidentDate, 10);
    const symptom = text(input.symptom, 1000);
    const incidentType = text(input.incidentType, 100);
    const repairStatus = text(input.repairStatus, 20);
    const breakdownAt = text(input.breakdownAt, 16);
    const finishedAt = text(input.finishedAt, 16);
    const technician = text(input.technician, 150);
    if (!isValidIsoDate(incidentDate)) throw createDomainError('Ngày xảy ra sự cố không hợp lệ.');
    if (!incidentType || !symptom) throw createDomainError('Cần nhập tên và mô tả sự cố.');
    if (!['in_progress', 'completed'].includes(repairStatus))
        throw createDomainError('Tình trạng sửa chữa không hợp lệ.');
    if (!isValidLocalDateTime(breakdownAt) || !isValidLocalDateTime(finishedAt))
        throw createDomainError('Thời gian hỏng hoặc hoàn thành không hợp lệ.');
    if (finishedAt && (!breakdownAt || finishedAt < breakdownAt))
        throw createDomainError('Thời gian hoàn thành phải sau thời gian hỏng.');
    if (breakdownAt && breakdownAt.slice(0, 10) < incidentDate)
        throw createDomainError('Thời gian hỏng không được trước ngày sự cố.');
    if (repairStatus === 'completed' && (!finishedAt || !technician || !text(input.repairSteps))) {
        throw createDomainError(
            'Khi hoàn thành, cần nhập thời gian hoàn thành, người sửa và các bước xử lý.'
        );
    }
    if (repairStatus === 'in_progress' && finishedAt)
        throw createDomainError('Việc đang sửa chưa thể có thời gian hoàn thành.');
    const partId = input.partId ? Number(input.partId) : null;
    const quantity = partId ? Number(input.partQuantity) : null;
    const item = partId ? data.parts_items.find((part) => part.id === partId) : null;
    if (partId && !item) throw createDomainError('Phụ tùng không hợp lệ.');
    if (partId && (!Number.isFinite(quantity) || quantity <= 0 || quantity > 100000))
        throw createDomainError('Số lượng phụ tùng không hợp lệ.');
    const photoUrl = text(input.photoUrl, 500);
    const videoUrl = text(input.videoUrl, 500);
    for (const url of [photoUrl, videoUrl]) {
        if (url && !/^https?:\/\//i.test(url))
            throw createDomainError('Liên kết ảnh/video cần bắt đầu bằng http:// hoặc https://.');
    }
    const downtimeMinutes =
        breakdownAt && finishedAt
            ? Math.round((Date.parse(finishedAt) - Date.parse(breakdownAt)) / 60000)
            : null;
    return {
        machine_id: machine.id,
        incident_date: incidentDate,
        incident_type: incidentType,
        position: text(input.position, 150),
        symptom,
        breakdown_at: breakdownAt || null,
        finished_at: finishedAt || null,
        downtime_minutes: downtimeMinutes,
        root_cause: text(input.rootCause, 1000),
        repair_steps: text(input.repairSteps, 2000),
        technician,
        recommendation: text(input.recommendation, 1000),
        repair_status: repairStatus,
        parts: item
            ? [
                  {
                      item_id: item.id,
                      part_name: item.name,
                      part_code: item.model || item.manufacturer_part_no || null,
                      quantity
                  }
              ]
            : [],
        photo_url: photoUrl || null,
        video_url: videoUrl || null
    };
}

export async function createManualRepair(input, machineId, baseData) {
    const draft = validateRepairDraft(input, baseData, machineId);
    return createManualRepairRecord(draft);
}
