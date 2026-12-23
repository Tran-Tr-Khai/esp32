import { getFlowReadings } from '../../models/water/flow.model.js';
import { getWaterUsageBuckets } from '../../models/water/usage-intervals.model.js';
import { toVietnamISOString } from '../../utils/postgres.js';

function normalizeDeviceIds(value) {
    if (Array.isArray(value)) {
        return value.map(String).map((id) => id.trim()).filter(Boolean);
    }
    return String(value || '').split(',').map((id) => id.trim()).filter(Boolean);
}

function normalizeValue(value) {
    return value === null || value === undefined ? null : Number(value);
}

export async function getFlowHistoryData(
    location,
    deviceIdOrList,
    param,
    fromDate,
    toDate,
    granularity = 'hourly'
) {
    if (!['flow', 'total'].includes(param)) throw new Error(`Invalid flow parameter: ${param}`);
    if (!['raw', 'hourly'].includes(granularity)) {
        throw new Error(`Invalid flow granularity: ${granularity}`);
    }
    const deviceIds = normalizeDeviceIds(deviceIdOrList);

    if (param === 'total' && granularity === 'hourly') {
        const rows = await getWaterUsageBuckets({
            fromDate,
            toDate,
            bucket: 'hour',
            locations: location && location !== 'all' ? [location] : [],
            deviceIds
        });
        return {
            series: rows.map((row) => ({ hour: Number(row.bucket), value: row.consume_m3 }))
        };
    }

    const rows = await getFlowReadings(location, deviceIds, param, fromDate, toDate, granularity);
    if (granularity === 'raw') {
        return {
            series: rows.map((row) => ({
                timestamp: toVietnamISOString(row.timestamp),
                value: normalizeValue(row.value)
            }))
        };
    }
    return {
        series: rows.map((row) => ({
            hour: Number(row.hour),
            value: normalizeValue(row.value)
        }))
    };
}
