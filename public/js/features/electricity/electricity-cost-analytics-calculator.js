import { buildDailyConsumptionTrendSeries } from './electricity-report-shared.js';

export const ELECTRICITY_TARIFF_RATES = Object.freeze({
    BT: 1833,
    CD: 3398,
    TD: 1190
});

const MONTH_LABELS = Object.freeze([
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec'
]);

const MANUAL_EVN_WEB_MONTHLY_COSTS = Object.freeze({
    2026: [
        1480752120,
        872069920,
        1072107400,
        973865920,
        1101093640,
        1180817920
    ]
});

function roundKwh(value) {
    return Math.round(Number(value || 0) * 1000) / 1000;
}

function roundCurrency(value) {
    return Math.round(Number(value || 0));
}

function sumValues(values) {
    return (values || []).reduce((total, value) => total + Number(value || 0), 0);
}

function getResponseData(response) {
    if (response && typeof response === 'object' && 'data' in response) {
        return response.data;
    }
    return response || null;
}

function getReportLocations(response) {
    const data = getResponseData(response);
    return Array.isArray(data?.locations) ? data.locations : [];
}

function extractConsumptionMonthTotal(response) {
    return roundKwh(Number(response?.total || 0));
}

function extractSolarMonthTotal(response) {
    const data = getResponseData(response);
    return roundKwh(
        Number(
            data?.total_meter_kwh ??
            data?.total_meter_production_kwh ??
            data?.meter_production_kwh ??
            data?.total ??
            0
        )
    );
}

function extractSolarHourlyValues(response) {
    const data = getResponseData(response);
    const labels = Array.isArray(data?.labels) ? data.labels : [];
    const values = Array(labels.length).fill(0);
    const generationSeries = Array.isArray(data?.series) ? data.series[0] : null;
    const sourceValues = Array.isArray(generationSeries?.values) ? generationSeries.values : [];

    labels.forEach((_, index) => {
        values[index] = roundKwh(sourceValues[index] || 0);
    });

    return values;
}

function extractConsumptionHourlyValues(response) {
    const labels = Array.isArray(response?.labels) ? response.labels : [];
    const values = Array(labels.length).fill(0);

    (response?.series || []).forEach((series) => {
        if (!series || series.type === 'line' || series.key === 'yesterday') {
            return;
        }

        const seriesValues = Array.isArray(series.values) ? series.values : [];
        seriesValues.forEach((value, index) => {
            if (index < values.length) {
                values[index] += Number(value || 0);
            }
        });
    });

    return values.map(roundKwh);
}

function normalizeHour(date, hour) {
    const base = new Date(`${date}T00:00:00`);
    base.setHours(hour);
    return base.getDay();
}

function getTariffBand(date, hour) {
    const dayOfWeek = normalizeHour(date, hour);
    const minutes = hour * 60;

    if (dayOfWeek === 0) {
        return minutes >= 240 && minutes < 1320 ? 'BT' : 'TD';
    }

    if ((minutes >= 570 && minutes < 690) || (minutes >= 1020 && minutes < 1200)) {
        return 'CD';
    }

    if (minutes >= 1320 || minutes < 240) {
        return 'TD';
    }

    return 'BT';
}

function buildTariffBreakdown(date, estimatedEvnHourlyValues) {
    const breakdown = {
        BT: { key: 'BT', label: 'BT', rate: ELECTRICITY_TARIFF_RATES.BT, kwh: 0, cost: 0 },
        CD: { key: 'CD', label: 'CD', rate: ELECTRICITY_TARIFF_RATES.CD, kwh: 0, cost: 0 },
        TD: { key: 'TD', label: 'TD', rate: ELECTRICITY_TARIFF_RATES.TD, kwh: 0, cost: 0 }
    };

    (estimatedEvnHourlyValues || []).forEach((value, hour) => {
        const band = getTariffBand(date, hour);
        const kwh = Math.max(0, Number(value || 0));
        const bucket = breakdown[band];
        bucket.kwh += kwh;
        bucket.cost += kwh * bucket.rate;
    });

    return Object.values(breakdown).map((item) => ({
        ...item,
        kwh: roundKwh(item.kwh),
        cost: roundCurrency(item.cost)
    }));
}

export function buildMonthlyOverview({ yearMonth, consumptionMonthResponse, solarMonthResponse }) {
    const totalConsumptionKwh = extractConsumptionMonthTotal(consumptionMonthResponse);
    const solarGenerationKwh = extractSolarMonthTotal(solarMonthResponse);
    const solarCoverageKwh = Math.min(totalConsumptionKwh, solarGenerationKwh);
    const estimatedEvnKwh = Math.max(0, totalConsumptionKwh - solarCoverageKwh);

    return {
        period: { type: 'month', yearMonth },
        totalConsumptionKwh,
        solarGenerationKwh,
        solarCoverageKwh,
        estimatedEvnKwh
    };
}

export function buildMonthlyCostOverview({ yearMonth, evnYearHistoryResponse, solarMonthResponse }) {
    const monthNumber = Number(String(yearMonth || '').split('-')[1] || 0);
    const evnRows = Array.isArray(evnYearHistoryResponse?.currentYear) ? evnYearHistoryResponse.currentYear : [];
    const evnRow = evnRows.find((row) => Number(row?.month || 0) === monthNumber);
    const solarGenerationKwh = extractSolarMonthTotal(solarMonthResponse);
    const solarCostVnd = roundCurrency(solarGenerationKwh * 1657.5);
    const estimatedEvnCostVnd = roundCurrency(Number(evnRow?.cost || 0));

    return {
        period: { type: 'month', yearMonth },
        totalCostVnd: roundCurrency(solarCostVnd + estimatedEvnCostVnd),
        solarCostVnd,
        estimatedEvnCostVnd
    };
}

export function buildDailyBalance({ date, consumptionTodayResponse, solarTodayResponse }) {
    const labels = Array.isArray(consumptionTodayResponse?.labels)
        ? consumptionTodayResponse.labels
        : Array.isArray(getResponseData(solarTodayResponse)?.labels)
            ? getResponseData(solarTodayResponse).labels
            : Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, '0')}:00`);

    const consumptionHourly = extractConsumptionHourlyValues(consumptionTodayResponse);
    const solarHourlyRaw = extractSolarHourlyValues(solarTodayResponse);
    const hourlyCount = Math.max(labels.length, consumptionHourly.length, solarHourlyRaw.length);

    const normalizedLabels = Array.from({ length: hourlyCount }, (_, hour) =>
        labels[hour] || `${String(hour).padStart(2, '0')}:00`
    );

    const solarCoverageHourly = Array.from({ length: hourlyCount }, (_, hour) => {
        const consumption = Number(consumptionHourly[hour] || 0);
        const solar = Number(solarHourlyRaw[hour] || 0);
        return roundKwh(Math.min(consumption, solar));
    });

    const estimatedEvnHourly = Array.from({ length: hourlyCount }, (_, hour) => {
        const consumption = Number(consumptionHourly[hour] || 0);
        const solarCoverage = Number(solarCoverageHourly[hour] || 0);
        return roundKwh(Math.max(0, consumption - solarCoverage));
    });

    const solarSurplusHourly = Array.from({ length: hourlyCount }, (_, hour) => {
        const consumption = Number(consumptionHourly[hour] || 0);
        const solar = Number(solarHourlyRaw[hour] || 0);
        return roundKwh(Math.max(0, solar - consumption));
    });

    const totalConsumptionKwh = roundKwh(sumValues(consumptionHourly));
    const solarGenerationKwh = roundKwh(sumValues(solarHourlyRaw));
    const solarCoverageKwh = roundKwh(sumValues(solarCoverageHourly));
    const solarSurplusKwh = roundKwh(sumValues(solarSurplusHourly));
    const estimatedEvnKwh = roundKwh(sumValues(estimatedEvnHourly));
    const tariffBreakdown = buildTariffBreakdown(date, estimatedEvnHourly);
    const estimatedEvnCostVnd = tariffBreakdown.reduce((total, item) => total + Number(item.cost || 0), 0);

    return {
        period: { type: 'day', date },
        labels: normalizedLabels,
        consumptionHourly,
        solarHourlyRaw,
        solarCoverageHourly,
        solarSurplusHourly,
        estimatedEvnHourly,
        totalConsumptionKwh,
        solarGenerationKwh,
        solarCoverageKwh,
        solarSurplusKwh,
        estimatedEvnKwh,
        tariffBreakdown,
        estimatedEvnCostVnd: roundCurrency(estimatedEvnCostVnd)
    };
}

export function buildMonthlyDayBalanceSeries({ consumptionMonthResponse, solarDailyValues }) {
    const consumptionSeries = buildDailyConsumptionTrendSeries(consumptionMonthResponse);
    const labels = Array.isArray(consumptionSeries.labels) ? consumptionSeries.labels : [];
    const meterDailyKwh = Array.isArray(consumptionSeries.values) ? consumptionSeries.values.map(roundKwh) : [];
    const solarGenerationDailyKwh = labels.map((_, index) => roundKwh(Number(solarDailyValues?.[index] || 0)));
    const solarCoverageDailyKwh = labels.map((_, index) => {
        const consumption = Number(meterDailyKwh[index] || 0);
        const solar = Number(solarGenerationDailyKwh[index] || 0);
        return roundKwh(Math.min(consumption, solar));
    });
    const estimatedEvnDailyKwh = labels.map((_, index) => {
        const consumption = Number(meterDailyKwh[index] || 0);
        const solarCoverage = Number(solarCoverageDailyKwh[index] || 0);
        return roundKwh(Math.max(0, consumption - solarCoverage));
    });

    return {
        labels,
        meterDailyKwh,
        solarGenerationDailyKwh,
        solarCoverageDailyKwh,
        estimatedEvnDailyKwh,
        maxDailyKwh: roundKwh(Math.max(...meterDailyKwh, 0)),
        totalConsumptionKwh: roundKwh(sumValues(meterDailyKwh)),
        solarGenerationKwh: roundKwh(sumValues(solarGenerationDailyKwh)),
        solarCoverageKwh: roundKwh(sumValues(solarCoverageDailyKwh)),
        estimatedEvnKwh: roundKwh(sumValues(estimatedEvnDailyKwh))
    };
}

export function buildMonthlyYearBalanceSeries({ evnYearHistoryResponse, solarMonthlyResponse }) {
    const evnRows = Array.isArray(evnYearHistoryResponse?.currentYear) ? evnYearHistoryResponse.currentYear : [];
    const yearLabel = evnYearHistoryResponse?.currentYearLabel || '';
    const labels = MONTH_LABELS;
    const year = Number.parseInt(yearLabel, 10);

    const evnByMonth = new Map(
        evnRows.map((row) => [Number(row?.month || 0), row])
    );

    const solarResponses = Array.isArray(solarMonthlyResponse) ? solarMonthlyResponse : [];
    const solarKwh = Array.from({ length: 12 }, (_, index) => {
        const response = solarResponses[index];
        const data = response?.data || response;
        return roundKwh(Number(data?.total_meter_kwh || 0));
    });

    const evnKwh = Array.from({ length: 12 }, (_, index) => roundKwh(Number(evnByMonth.get(index + 1)?.kwh || 0)));
    const evnCost = Array.from({ length: 12 }, (_, index) => roundCurrency(Number(evnByMonth.get(index + 1)?.cost || 0)));
    const solarCost = solarKwh.map((value) => roundCurrency(Number(value || 0) * 1657.5));
    const evnWebMonthlyCosts = Array.from({ length: 12 }, (_, index) => {
        const yearCosts = MANUAL_EVN_WEB_MONTHLY_COSTS[year];
        return Number.isFinite(yearCosts?.[index]) ? roundCurrency(yearCosts[index]) : null;
    });
    const evnWebTotalCosts = evnWebMonthlyCosts.map((actual, index) => {
        const solar = Number(solarCost[index] || 0);
        return Number.isFinite(actual) ? roundCurrency(actual + solar) : null;
    });
    const evnWebDiffPct = evnWebMonthlyCosts.map((actual, index) => {
        const estimated = Number(evnCost[index] || 0);
        if (!Number.isFinite(actual) || estimated <= 0) {
            return null;
        }
        return roundKwh(((actual - estimated) / estimated) * 100);
    });

    return {
        yearLabel,
        labels,
        solarKwh,
        evnKwh,
        solarCost,
        evnCost,
        evnWebMonthlyCosts,
        evnWebTotalCosts,
        evnWebDiffPct
    };
}
