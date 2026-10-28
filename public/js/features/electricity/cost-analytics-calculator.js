import {
    buildDailyConsumptionTrendSeries,
    extractSolarBarValues
} from './report-transformers.js';

const ESCO_PRICE_VND_PER_KWH = 1657.5;
const TARIFF_RATES_VND_PER_KWH = Object.freeze({
    offPeak: 1190,
    normal: 1833,
    rushHour: 3398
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
    2026: [1480752120, 872069920, 1072107400, 973865920, 1101093640, 1180817920]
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

export function buildMonthlyCostOverview({
    yearMonth,
    evnYearHistoryResponse,
    solarMonthResponse
}) {
    const monthNumber = Number(String(yearMonth || '').split('-')[1] || 0);
    const evnRows = Array.isArray(evnYearHistoryResponse?.currentYear)
        ? evnYearHistoryResponse.currentYear
        : [];
    const evnRow = evnRows.find((row) => Number(row?.month || 0) === monthNumber);
    const solarGenerationKwh = extractSolarMonthTotal(solarMonthResponse);
    const solarCostVnd = roundCurrency(solarGenerationKwh * ESCO_PRICE_VND_PER_KWH);
    const estimatedEvnCostVnd = roundCurrency(Number(evnRow?.cost || 0));

    return {
        period: { type: 'month', yearMonth },
        totalCostVnd: roundCurrency(solarCostVnd + estimatedEvnCostVnd),
        solarCostVnd,
        estimatedEvnCostVnd
    };
}

export function buildMonthlyDayBalanceSeries({ consumptionMonthResponse, solarDailyValues }) {
    const consumptionSeries = buildDailyConsumptionTrendSeries(consumptionMonthResponse);
    const labels = Array.isArray(consumptionSeries.labels) ? consumptionSeries.labels : [];
    const meterDailyKwh = Array.isArray(consumptionSeries.values)
        ? consumptionSeries.values.map(roundKwh)
        : [];
    const seriesMap = new Map(
        (consumptionMonthResponse?.series || []).map((series) => [
            series.key,
            Array.isArray(series.values) ? series.values : []
        ])
    );
    const offPeakDailyKwh = labels.map((_, index) =>
        roundKwh(Number(seriesMap.get('offPeak')?.[index] || 0))
    );
    const normalDailyKwh = labels.map((_, index) =>
        roundKwh(Number(seriesMap.get('normal')?.[index] || 0))
    );
    const rushHourDailyKwh = labels.map((_, index) =>
        roundKwh(Number(seriesMap.get('rushHour')?.[index] || 0))
    );
    const solarGenerationDailyKwh = labels.map((_, index) =>
        roundKwh(Number(solarDailyValues?.[index] || 0))
    );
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
    const solarCoverageDailyCostVnd = solarCoverageDailyKwh.map((value) =>
        roundCurrency(value * ESCO_PRICE_VND_PER_KWH)
    );
    const estimatedEvnDailyCostVnd = labels.map((_, index) => {
        const consumption = Number(meterDailyKwh[index] || 0);
        const solarCoverage = Number(solarCoverageDailyKwh[index] || 0);
        const residualRatio = consumption > 0 ? Math.max(0, 1 - solarCoverage / consumption) : 0;

        return roundCurrency(
            offPeakDailyKwh[index] * residualRatio * TARIFF_RATES_VND_PER_KWH.offPeak +
                normalDailyKwh[index] * residualRatio * TARIFF_RATES_VND_PER_KWH.normal +
                rushHourDailyKwh[index] * residualRatio * TARIFF_RATES_VND_PER_KWH.rushHour
        );
    });

    return {
        labels,
        meterDailyKwh,
        solarGenerationDailyKwh,
        solarCoverageDailyKwh,
        estimatedEvnDailyKwh,
        solarCoverageDailyCostVnd,
        estimatedEvnDailyCostVnd,
        maxDailyKwh: roundKwh(Math.max(...meterDailyKwh, 0)),
        maxDailyCostVnd: Math.max(
            ...labels.map(
                (_, index) =>
                    Number(solarCoverageDailyCostVnd[index] || 0) +
                    Number(estimatedEvnDailyCostVnd[index] || 0)
            ),
            0
        ),
        totalConsumptionKwh: roundKwh(sumValues(meterDailyKwh)),
        solarGenerationKwh: roundKwh(sumValues(solarGenerationDailyKwh)),
        solarCoverageKwh: roundKwh(sumValues(solarCoverageDailyKwh)),
        estimatedEvnKwh: roundKwh(sumValues(estimatedEvnDailyKwh))
    };
}

export function buildMonthlyYearBalanceSeries({ evnYearHistoryResponse, solarMonthlyResponse }) {
    const evnRows = Array.isArray(evnYearHistoryResponse?.currentYear)
        ? evnYearHistoryResponse.currentYear
        : [];
    const yearLabel = evnYearHistoryResponse?.currentYearLabel || '';
    const labels = MONTH_LABELS;
    const year = Number.parseInt(yearLabel, 10);

    const evnByMonth = new Map(evnRows.map((row) => [Number(row?.month || 0), row]));

    const solarResponses = Array.isArray(solarMonthlyResponse)
        ? solarMonthlyResponse
        : extractSolarBarValues(solarMonthlyResponse);
    const solarKwh = Array.from({ length: 12 }, (_, index) => {
        const response = solarResponses[index];
        const data = response?.data || response;
        return roundKwh(Number(data?.total_meter_kwh ?? data?.meter_production_kwh ?? data ?? 0));
    });

    const evnKwh = Array.from({ length: 12 }, (_, index) =>
        roundKwh(Number(evnByMonth.get(index + 1)?.kwh || 0))
    );
    const evnCost = Array.from({ length: 12 }, (_, index) =>
        roundCurrency(Number(evnByMonth.get(index + 1)?.cost || 0))
    );
    const solarCost = solarKwh.map((value) =>
        roundCurrency(Number(value || 0) * ESCO_PRICE_VND_PER_KWH)
    );
    const evnWebMonthlyCosts = Array.from({ length: 12 }, (_, index) => {
        const yearCosts = MANUAL_EVN_WEB_MONTHLY_COSTS[year];
        return Number.isFinite(yearCosts?.[index]) ? roundCurrency(yearCosts[index]) : null;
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
        evnWebDiffPct
    };
}
