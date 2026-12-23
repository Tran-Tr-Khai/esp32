import {
    getMeterMonthlyCosts,
    getCostSummary,
    getHourlyCostBreakdown,
    getMonthlyDailyCostBreakdown
} from '../../models/electricity/powermeter-kpi.model.js';
import {
    getEVNMonthlyCosts,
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
    const from = `${year - 1}-01-01`;
    const to = `${year}-12-31`;
    const rows = isEvnLocation(location, source)
        ? await getEVNMonthlyCosts(from, to)
        : await getMeterMonthlyCosts(location, from, to);
    const periods = new Map(rows.map((row) => [row.period, row]));

    function getYear(value) {
        return Array.from({ length: 12 }, (_, index) => {
            const month = index + 1;
            const row = periods.get(`${value}-${String(month).padStart(2, '0')}`);
            return {
                month,
                estimated: Boolean(row?.estimated),
                hasData: Boolean(row),
                cost: Number(row?.cost ?? 0),
                kwh: Math.round(Number(row?.kwh ?? 0) * 10) / 10
            };
        });
    }

    return {
        lastYear: getYear(year - 1),
        currentYear: getYear(year),
        lastYearLabel: String(year - 1),
        currentYearLabel: String(year)
    };
}
