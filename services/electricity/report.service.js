import { getAllLocationsSummary } from '../../models/electricity/powermeter.model.js';
import { getEVNCostSummary } from '../../models/electricity/evn-kpi.model.js';
import { getMonthlySummary as getSolarMonthlySummary } from '../../models/solar/solar.model.js';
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

export async function getElectricityReportLocationsSummary(month = null, year = null) {
    const locations = await getAllLocationsSummary(month, year);
    const today = todayInVietnam();
    const targetYear = year || Number(today.slice(0, 4));
    const targetMonth = month || Number(today.slice(5, 7));
    const firstDay = `${targetYear}-${String(targetMonth).padStart(2, '0')}-01`;
    const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).toISOString().slice(0, 10);

    const [evnSummary, solarSummary] = await Promise.all([
        getEVNCostSummary(firstDay, lastDay),
        getSolarMonthlySummary(targetYear, targetMonth)
    ]);

    if (evnSummary.hasData) {
        locations.push({
            location: 'EVN',
            monthly_kwh: evnSummary.totalKwh,
            monthly_cost: evnSummary.total
        });
    }

    const solarKwhValue = solarSummary?.total_meter_kwh;
    if (solarKwhValue != null && Number.isFinite(Number(solarKwhValue))) {
        const totalSolarKwh = Number(solarKwhValue);
        locations.push({
            location: 'Solar',
            monthly_kwh: totalSolarKwh,
            monthly_cost: Math.round(totalSolarKwh * ESCO_PRICE_VND_PER_KWH)
        });
    }

    locations.sort((left, right) => {
        const leftIndex = LOCATION_ORDER.indexOf(left.location);
        const rightIndex = LOCATION_ORDER.indexOf(right.location);
        return (leftIndex === -1 ? 999 : leftIndex) - (rightIndex === -1 ? 999 : rightIndex);
    });
    return { locations };
}
