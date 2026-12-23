const DEFAULT_PALETTE = [
    '#2E86AB',
    '#F39C12',
    '#8E44AD',
    '#27AE60',
    '#E74C3C',
    '#5D6D7E',
    '#16A085',
    '#D35400',
    '#7D3C98',
    '#3498DB'
];

const SOURCE_LOCATION_COLORS = Object.freeze({
    evn: '#8E44AD',
    solar: '#F39C12'
});

function sumItemValues(items, key) {
    return (items || []).reduce((total, item) => total + Number(item?.[key] || 0), 0);
}

function isSourceSummaryLocation(location) {
    const value = String(location || '')
        .trim()
        .toLowerCase();
    return value.includes('evn') || value.includes('solar');
}

function isOtherSummaryLocation(location) {
    return (
        String(location || '')
            .trim()
            .toLowerCase() === 'other'
    );
}

export function isExcludedReportLocation(location) {
    const value = String(location || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');
    return value === 'electric station 1' || value === 'electric station 2';
}

export function formatKwh(value) {
    if (value == null || (typeof value === 'string' && value.trim() === '')) return '--';
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return '--';
    return `${numeric.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} kWh`;
}

export function formatMeterCellValue(column, value) {
    if (value === null || value === undefined) return '--';
    if (column === 'timestamp') return formatTimestamp(value);
    if (column === 'power_factor') return formatDecimal(value, 3);
    if (column.includes('power') || column.includes('current') || column.includes('voltage')) {
        return formatDecimal(value, 2);
    }
    if (column.includes('energy')) return formatDecimal(value, 4);
    return value;
}

function formatDecimal(value, fractionDigits) {
    const number = Number(value);
    return Number.isFinite(number) ? number.toFixed(fractionDigits) : '--';
}

function formatTimestamp(value) {
    if (!value) return '--';

    const date = new Date(value);
    return Number.isNaN(date.getTime())
        ? '--'
        : date.toLocaleString('en-GB', {
              year: 'numeric',
              month: '2-digit',
              day: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
              hour12: false
          });
}

export function buildLocationColorMap(items, { valueKey = 'monthly_kwh' } = {}) {
    const colorMap = {};

    (items || [])
        .slice()
        .sort((left, right) => Number(right?.[valueKey] || 0) - Number(left?.[valueKey] || 0))
        .forEach((item, index) => {
            if (!item?.location) return;
            const location = String(item.location).trim().toLowerCase();
            const sourceColor = location.includes('evn')
                ? SOURCE_LOCATION_COLORS.evn
                : location.includes('solar') || location.includes('điện mặt trời')
                  ? SOURCE_LOCATION_COLORS.solar
                  : null;

            colorMap[item.location] = sourceColor || DEFAULT_PALETTE[index % DEFAULT_PALETTE.length];
        });

    return colorMap;
}

function buildOtherSummaryLocation(items, { sourceTodayKwh } = {}) {
    const sourceItems = (items || []).filter(
        (item) => item && isSourceSummaryLocation(item.location)
    );
    const regularItems = (items || []).filter(
        (item) =>
            item &&
            item.location &&
            !isSourceSummaryLocation(item.location) &&
            !isOtherSummaryLocation(item.location)
    );

    return {
        location: 'Other',
        monthly_cost: Math.max(
            0,
            Math.round(
                sumItemValues(sourceItems, 'monthly_cost') -
                    sumItemValues(regularItems, 'monthly_cost')
            )
        ),
        monthly_kwh: Math.max(
            0,
            sumItemValues(sourceItems, 'monthly_kwh') - sumItemValues(regularItems, 'monthly_kwh')
        ),
        today_kwh: Math.max(
            0,
            Number(sourceTodayKwh ?? sumItemValues(sourceItems, 'today_kwh')) -
                sumItemValues(regularItems, 'today_kwh')
        )
    };
}

export function buildElectricityDistributionModel(items, { sourceTodayKwh } = {}) {
    const summaryItems = Array.isArray(items) ? items.filter(Boolean) : [];
    const locations = summaryItems.filter(
        (item) =>
            item.location &&
            !isSourceSummaryLocation(item.location) &&
            !isOtherSummaryLocation(item.location)
    );
    const other = buildOtherSummaryLocation(summaryItems, { sourceTodayKwh });
    const distributionItems = [...locations, other];

    return {
        items: distributionItems,
        other,
        totalKwh: sumItemValues(distributionItems, 'monthly_kwh')
    };
}

function sumSeries(values) {
    return (values || []).reduce((sum, value) => sum + Number(value || 0), 0);
}

function toTrendSeriesMap(response) {
    return new Map(
        (response?.series || []).map((series) => [
            series.key,
            Array.isArray(series.values) ? series.values : []
        ])
    );
}

function toQualitySeries(response, key, length, fallback = 0) {
    const values = response?.quality?.[key];
    if (!Array.isArray(values)) {
        return Array(length).fill(fallback);
    }
    return Array.from({ length }, (_, index) => Number(values[index]) || 0);
}

export function buildDailyConsumptionTrendSeries(response) {
    const seriesMap = toTrendSeriesMap(response);
    const labels = Array.isArray(response?.labels) ? response.labels : [];
    const hasData = response?.hasData !== false;
    const values = labels.map((_, index) =>
        sumSeries([
            seriesMap.get('offPeak')?.[index],
            seriesMap.get('normal')?.[index],
            seriesMap.get('rushHour')?.[index]
        ])
    );
    const estimatedValues = toQualitySeries(response, 'estimatedValues', labels.length);
    const actualValues = toQualitySeries(response, 'actualValues', labels.length, 0).map(
        (value, index) =>
            response?.quality?.actualValues
                ? value
                : Math.max(0, values[index] - estimatedValues[index])
    );
    const missingIntervals = toQualitySeries(response, 'missingIntervals', labels.length);
    const estimatedIntervals = toQualitySeries(response, 'estimatedIntervals', labels.length);

    return {
        hasData,
        dataStatus: response?.dataStatus || (hasData ? 'complete' : 'empty'),
        missingSources: response?.missingSources || [],
        labels,
        values: hasData ? values : labels.map(() => null),
        actualValues: hasData ? actualValues : labels.map(() => null),
        estimatedValues: hasData ? estimatedValues : labels.map(() => null),
        estimatedIntervals: hasData ? estimatedIntervals : labels.map(() => null),
        missingIntervals,
        xTitle: 'Day of Month',
        yTitle: 'Energy (kWh)'
    };
}

export function buildMonthlyConsumptionTrendSeries(monthResponses) {
    const labels = Array.from({ length: 12 }, (_, index) => `T${index + 1}`);
    const values = Array(12).fill(0);
    const actualValues = Array(12).fill(0);
    const estimatedValues = Array(12).fill(0);
    const estimatedIntervals = Array(12).fill(0);
    const missingIntervals = Array(12).fill(0);
    const incompleteMonths = [];
    const failedMonths = [];
    let completeMonthCount = 0;

    (monthResponses || []).slice(0, 12).forEach((response, index) => {
        if (response?.hasData === false) {
            if (response.dataStatus === 'incomplete') incompleteMonths.push(labels[index]);
            if (response.dataStatus === 'error') failedMonths.push(labels[index]);
            values[index] = null;
            actualValues[index] = null;
            estimatedValues[index] = null;
            estimatedIntervals[index] = null;
            missingIntervals[index] = sumSeries(response.quality?.missingIntervals);
            return;
        }

        completeMonthCount += 1;

        const seriesMap = toTrendSeriesMap(response);
        values[index] = sumSeries([
            sumSeries(seriesMap.get('offPeak')),
            sumSeries(seriesMap.get('normal')),
            sumSeries(seriesMap.get('rushHour'))
        ]);
        const quality = response?.quality || {};
        estimatedValues[index] = sumSeries(quality.estimatedValues);
        estimatedIntervals[index] = sumSeries(quality.estimatedIntervals);
        actualValues[index] = Array.isArray(quality.actualValues)
            ? sumSeries(quality.actualValues)
            : Math.max(0, values[index] - estimatedValues[index]);
        missingIntervals[index] = sumSeries(quality.missingIntervals);
    });

    return {
        dataStatus: completeMonthCount > 0
            ? 'complete'
            : failedMonths.length > 0
              ? 'error'
              : incompleteMonths.length > 0
                ? 'incomplete'
                : 'empty',
        incompleteMonths,
        failedMonths,
        labels,
        values,
        actualValues,
        estimatedValues,
        estimatedIntervals,
        missingIntervals,
        xTitle: 'Month',
        yTitle: 'Energy (kWh)'
    };
}

export function extractSolarBarValues(response, { length, mode = 'daily', missingValue = 0 } = {}) {
    const source = response?.data && !Array.isArray(response.data) ? response.data : response;
    const values = Array.isArray(source?.solarTotal) ? source.solarTotal : [];
    const labels = Array.isArray(source?.labels) ? source.labels : [];
    const monthIndexes = new Map(
        ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].map(
            (label, index) => [label, index]
        )
    );
    const expectedLength = Number.isInteger(length) && length > 0 ? length : values.length;
    const normalized = Array(expectedLength).fill(missingValue);

    values.forEach((value, index) => {
        const label = labels[index];
        const dayIndex = Number.parseInt(String(label), 10) - 1;
        const monthIndex = monthIndexes.get(
            String(label || '')
                .trim()
                .toLowerCase()
        );
        const targetIndex =
            mode === 'daily' && Number.isInteger(dayIndex)
                ? dayIndex
                : mode === 'monthly' && Number.isInteger(monthIndex)
                  ? monthIndex
                  : index;

        if (targetIndex >= 0 && targetIndex < expectedLength) {
            const numeric = value == null || String(value).trim() === '' ? Number.NaN : Number(value);
            normalized[targetIndex] = Number.isFinite(numeric) ? numeric : missingValue;
        }
    });

    return normalized;
}
