import { formatMroDate, formatMroTime } from './date-utils.js';

function normalizeDateValue(value) {
    return value instanceof Date ? value.toISOString() : value;
}

export function buildMachineDetail(data, machine) {
    const repairs = (data.maintenance_repair_records || [])
        .filter((record) => record.machine_id === machine.id)
        .map((record) => {
            const incidentDate = normalizeDateValue(record.incident_date);
            const breakdownAt = normalizeDateValue(record.breakdown_at);
            const finishedAt = normalizeDateValue(record.finished_at);

            return {
                ...record,
                incident_date: incidentDate,
                breakdown_at: breakdownAt,
                finished_at: finishedAt,
                statusLabel: record.repair_status === 'completed' ? 'Đã hoàn thành' : 'Đang sửa',
                incidentDateLabel: formatMroDate(incidentDate),
                breakdownLabel: breakdownAt
                    ? `${formatMroTime(breakdownAt)} · ${formatMroDate(breakdownAt)}`
                    : null,
                finishedLabel: finishedAt
                    ? `${formatMroTime(finishedAt)} · ${formatMroDate(finishedAt)}`
                    : null,
                durationLabel:
                    record.downtime_minutes == null || String(record.downtime_minutes).trim() === ''
                        ? null
                        : record.downtime_minutes >= 60
                          ? `${Math.floor(record.downtime_minutes / 60)} giờ${record.downtime_minutes % 60 ? ` ${record.downtime_minutes % 60} phút` : ''}`
                          : `${record.downtime_minutes} phút`,
                partsLabel: (record.parts || [])
                    .map(
                        (part) =>
                            `${part.part_name || 'Phụ tùng'}${part.part_code ? ` (${part.part_code})` : ''}${part.quantity ? ` × ${part.quantity}` : ''}`
                    )
                    .join(', '),
                partNames: (record.parts || []).map((part) => part.part_name).join(', '),
                partCodes: (record.parts || []).map((part) => part.part_code).join(', ')
            };
        })
        .sort(
            (left, right) =>
                String(right.incident_date || '').localeCompare(String(left.incident_date || '')) ||
                right.id - left.id
        );

    return {
        machine,
        siteCode: data.assets_sites.find((site) => site.id === machine.site_id)?.code,
        repairs,
        bom: (data.parts_machine_bom || [])
            .filter((line) => line.machine_id === machine.id)
            .map((line) => ({
                ...line,
                item: (data.parts_items || []).find((item) => item.id === line.item_id)
            })),
        asOfDate: data.meta.asOfLocalDate
    };
}
