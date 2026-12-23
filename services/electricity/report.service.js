import { getLocationTotals } from '../../models/electricity/powermeter-kpi.model.js';
import { getSolarGenerationToday } from '../solar/solar.service.js';
import { getEVNCostSummary } from '../../models/electricity/evn-kpi.model.js';
import { getHourlyGeneration, getMonthlySummary as getSolarMonthlySummary } from '../../models/solar/solar.model.js';
import { ESCO_PRICE_VND_PER_KWH } from '../../public/js/core/energy-pricing.js';
import { todayInVietnam } from '../../utils/postgres.js';

const LOCATION_ORDER = [
    'EVN',
    'Solar',
    'Workshop 1',
    'Workshop 2',
    'Workshop 3',
    'Workshop 4',
    'Circulation',
    'boiler',
    'dirty water',
    'Domitory'
];

const summaries = new Map();
const SUMMARY_TTL_MS = 30_000;

export function getElectricityReportLocationsSummary(month = null, year = null) {
    const today = todayInVietnam();
    const targetYear = Number(year ?? today.slice(0, 4));
    const targetMonth = Number(month ?? today.slice(5, 7));
    if (!Number.isInteger(targetYear) || targetYear < 2000 || targetYear > 2100
        || !Number.isInteger(targetMonth) || targetMonth < 1 || targetMonth > 12) {
        throw new Error('Invalid month or year');
    };
    const firstDay = `${targetYear}-${String(targetMonth).padStart(2, '0')}-01`;
    const key = today + '/' + firstDay;
    const now = Date.now();
    for (const [id, entry] of summaries) {
        if (entry.expires <= now) summaries.delete(id);
    }
    if (summaries.has(key)) return summaries.get(key).pending;
    const pending = loadSummary(firstDay, targetYear, targetMonth, today).catch((error) => {
        if (summaries.get(key)?.pending === pending) summaries.delete(key);
        throw error;
    });
    if (summaries.size >= 24) summaries.delete(summaries.keys().next().value);
    summaries.set(key, { pending, expires: now + SUMMARY_TTL_MS });
    return pending;
}

async function loadSummary(firstDay, targetYear, targetMonth, today) {
    const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).toISOString().slice(0, 10);

    const currentMonth = firstDay <= today && today <= lastDay;
    // Use the same counter history for Today even when viewing an older month.
    const [locations, evnSummary, solarSummary, solarToday, current] = await Promise.all([
        getLocationTotals(firstDay, lastDay, today),
        getEVNCostSummary(firstDay, lastDay, [], today),
        getSolarMonthlySummary(targetYear, targetMonth),
        currentMonth ? getSolarGenerationToday({ date: today, hourlyGenerationProvider: getHourlyGeneration }) : null,
        currentMonth ? null : getElectricityReportLocationsSummary()
    ]);

    if (evnSummary.hasData) {
        locations.push({
            location: 'EVN',
            today_kwh: evnSummary.todayKwh,
            monthly_kwh: evnSummary.totalKwh,
            monthly_cost: evnSummary.total
        });
    }

    const solarKwhValue = solarSummary?.total_meter_kwh;
    if (solarKwhValue != null && Number.isFinite(Number(solarKwhValue))) {
        const totalSolarKwh = Number(solarKwhValue);
        locations.push({
            location: 'Solar',
            today_kwh: Math.max(0, Number(solarToday?.total ?? 0)),
            monthly_kwh: totalSolarKwh,
            monthly_cost: Math.round(totalSolarKwh * ESCO_PRICE_VND_PER_KWH)
        });
    }

    if (current) {
        const byLocation = new Map(current.locations.map((item) => [item.location, item.today_kwh]));
        for (const item of locations) item.today_kwh = byLocation.get(item.location) ?? 0;
    }

    locations.sort((left, right) => {
        const leftIndex = LOCATION_ORDER.indexOf(left.location);
        const rightIndex = LOCATION_ORDER.indexOf(right.location);
        return (leftIndex === -1 ? 999 : leftIndex) - (rightIndex === -1 ? 999 : rightIndex);
    });
    return { locations };
}
