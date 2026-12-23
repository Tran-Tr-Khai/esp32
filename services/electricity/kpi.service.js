import {
    getCostSummary,
    getHourlyCostBreakdown,
    getMonthlyDailyCostBreakdown
} from '../../models/electricity/powermeter-kpi.model.js';
import {
    getEVNCostSummary,
    getEVNHourlyCostBreakdown,
    getEVNMonthlyDailyCostBreakdown
} from '../../models/electricity/evn-kpi.model.js';

function isEvnLocation(location, source = null) {
    if (source === 'evn' || source === 'iot') return source === 'evn';
    const normalized = String(location || '').trim().replace(/\s+/g, ' ').toLowerCase();
    return normalized === 'evn' || normalized === 'evn (electricity company)';
}

export function getLocationCostSummary(location, fromDate, toDate, excludeDates = [], source = null) {
    return isEvnLocation(location, source)
        ? getEVNCostSummary(fromDate, toDate, excludeDates)
        : getCostSummary(location, fromDate, toDate, excludeDates);
}

export function getLocationHourlyBreakdown(
    location,
    targetDate,
    compareDate = null,
    meterIds = [],
    source = null
) {
    return isEvnLocation(location, source)
        ? getEVNHourlyCostBreakdown(targetDate, compareDate)
        : getHourlyCostBreakdown(location, targetDate, compareDate, meterIds);
}

export function getLocationMonthlyBreakdown(location, yearMonth, meterIds = [], source = null) {
    return isEvnLocation(location, source)
        ? getEVNMonthlyDailyCostBreakdown(yearMonth)
        : getMonthlyDailyCostBreakdown(location, yearMonth, meterIds);
}

export async function getLocationYearlyCost(location, year, source = null) {
    async function getYear(yearValue) {
        const output = [];
        for (let month = 1; month <= 12; month += 1) {
            const yearMonth = `${yearValue}-${String(month).padStart(2, '0')}`;
            const rows = await getLocationMonthlyBreakdown(location, yearMonth, [], source);
            const cost = rows.reduce((sum, row) => sum + (Number(row.cost) || 0), 0);
            const kwh = rows.reduce((sum, row) => sum + (Number(row.kwh) || 0), 0);
            output.push({
                month,
                estimated: rows.some((row) => row.estimated || row.estimatedIntervals > 0 || (Number(row.estimatedKwh) || 0) > 0),
                hasData: rows.some((row) => row.meterCount == null || row.meterCount > 0),
                cost: Math.round(cost),
                kwh: Math.round(kwh * 10) / 10
            });
        }
        return output;
    }

    const [lastYear, currentYear] = await Promise.all([getYear(year - 1), getYear(year)]);
    return {
        lastYear,
        currentYear,
        lastYearLabel: String(year - 1),
        currentYearLabel: String(year)
    };
}
