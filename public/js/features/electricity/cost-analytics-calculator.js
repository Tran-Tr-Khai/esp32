import { buildDailyConsumptionTrendSeries, extractSolarBarValues } from './report-transformers.js';
import { ESCO_PRICE_VND_PER_KWH } from '../../core/energy-pricing.js';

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
    if (response?.hasData === false) return null;
    const value = response?.total;
    return value == null || String(value).trim() === '' || !Number.isFinite(Number(value))
        ? null
        : roundKwh(Number(value));
}

function extractSolarMonthTotal(response) {
    if (response?.success === false) return null;
    const data = getResponseData(response);
    const value =
        data?.total_meter_kwh ??
        data?.total_meter_production_kwh ??
        data?.meter_production_kwh ??
        data?.total;
    return value == null || String(value).trim() === '' || !Number.isFinite(Number(value))
        ? null
        : roundKwh(Number(value));
}

export function buildMonthlyOverview({ yearMonth, consumptionMonthResponse, solarMonthResponse }) {
    const totalConsumptionKwh = extractConsumptionMonthTotal(consumptionMonthResponse);
    const solarGenerationKwh = extractSolarMonthTotal(solarMonthResponse);
    const hasCompleteSources = totalConsumptionKwh != null && solarGenerationKwh != null;
    const solarCoverageKwh = hasCompleteSources
        ? Math.min(totalConsumptionKwh, solarGenerationKwh)
        : null;
    const estimatedEvnKwh = hasCompleteSources
        ? Math.max(0, totalConsumptionKwh - solarCoverageKwh)
        : null;

    return {
        period: { type: 'month', yearMonth },
        hasCompleteSources,
        missingSources: [
            ...(totalConsumptionKwh == null ? ['electricity consumption'] : []),
            ...(solarGenerationKwh == null ? ['solar production'] : [])
        ],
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
    const hasEvnData = evnRow?.hasData === true;
    const solarCostVnd =
        solarGenerationKwh == null
            ? null
            : roundCurrency(solarGenerationKwh * ESCO_PRICE_VND_PER_KWH);
    const estimatedEvnCostVnd =
        !hasEvnData || evnRow?.cost == null || !Number.isFinite(Number(evnRow.cost))
            ? null
            : roundCurrency(Number(evnRow.cost));
    const hasCompleteSources = solarCostVnd != null && estimatedEvnCostVnd != null;

    return {
        period: { type: 'month', yearMonth },
        hasCompleteSources,
        missingSources: [
            ...(solarCostVnd == null ? ['solar production'] : []),
            ...(estimatedEvnCostVnd == null ? ['EVN cost'] : [])
        ],
        totalCostVnd: hasCompleteSources ? roundCurrency(solarCostVnd + estimatedEvnCostVnd) : null,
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
    const solarGenerationDailyKwh = labels.map((_, index) => {
        const value = solarDailyValues?.[index];
        return value == null || !Number.isFinite(Number(value)) ? null : roundKwh(Number(value));
    });
    const solarCoverageDailyKwh = labels.map((_, index) => {
        if (solarGenerationDailyKwh[index] == null) return null;
        const consumption = Number(meterDailyKwh[index] || 0);
        const solar = Number(solarGenerationDailyKwh[index] || 0);
        return roundKwh(Math.min(consumption, solar));
    });
    const estimatedEvnDailyKwh = labels.map((_, index) => {
        if (solarCoverageDailyKwh[index] == null) return null;
        const consumption = Number(meterDailyKwh[index] || 0);
        const solarCoverage = Number(solarCoverageDailyKwh[index] || 0);
        return roundKwh(Math.max(0, consumption - solarCoverage));
    });
    const solarCoverageDailyCostVnd = solarCoverageDailyKwh.map((value) =>
        value == null ? null : roundCurrency(value * ESCO_PRICE_VND_PER_KWH)
    );
    const estimatedEvnDailyCostVnd = labels.map((_, index) => {
        if (solarCoverageDailyKwh[index] == null) return null;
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
        hasSolarData: solarGenerationDailyKwh.some((value) => Number.isFinite(value)),
        hasConsumptionData: extractConsumptionMonthTotal(consumptionMonthResponse) != null,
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

export function buildMonthlyYearBalanceSeries({
    evnYearHistoryResponse,
    solarMonthlyResponse,
    yearLabel: requestedYearLabel = ''
}) {
    const evnRows = Array.isArray(evnYearHistoryResponse?.currentYear)
        ? evnYearHistoryResponse.currentYear
        : [];
    const yearLabel = evnYearHistoryResponse?.currentYearLabel || String(requestedYearLabel || '');
    const labels = MONTH_LABELS;
    const year = Number.parseInt(yearLabel, 10);

    const evnByMonth = new Map(evnRows.map((row) => [Number(row?.month || 0), row]));

    const solarResponses = Array.isArray(solarMonthlyResponse)
        ? solarMonthlyResponse
        : extractSolarBarValues(solarMonthlyResponse);
    const solarKwh = Array.from({ length: 12 }, (_, index) => {
        const response = solarResponses[index];
        const data = response?.data || response;
        const value = data?.total_meter_kwh ?? data?.meter_production_kwh ?? data;
        return value == null || !Number.isFinite(Number(value)) ? null : roundKwh(Number(value));
    });

    const evnKwh = Array.from({ length: 12 }, (_, index) => {
        const row = evnByMonth.get(index + 1);
        return row?.hasData === true && Number.isFinite(Number(row.kwh))
            ? roundKwh(Number(row.kwh))
            : null;
    });
    const evnCost = Array.from({ length: 12 }, (_, index) => {
        const row = evnByMonth.get(index + 1);
        return row?.hasData === true && Number.isFinite(Number(row.cost))
            ? roundCurrency(Number(row.cost))
            : null;
    });
    const solarCost = solarKwh.map((value) =>
        Number.isFinite(value) ? roundCurrency(value * ESCO_PRICE_VND_PER_KWH) : null
    );
    const evnWebMonthlyCosts = Array.from({ length: 12 }, (_, index) => {
        const yearCosts = MANUAL_EVN_WEB_MONTHLY_COSTS[year];
        return Number.isFinite(yearCosts?.[index]) ? roundCurrency(yearCosts[index]) : null;
    });
    const evnWebDiffPct = evnWebMonthlyCosts.map((actual, index) => {
        const estimated = Number(evnCost[index]);
        if (!Number.isFinite(actual) || !Number.isFinite(estimated) || estimated <= 0) {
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
