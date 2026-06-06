import { createChartJsFactory } from '../../charts/chart-factory.js';
import {
    formatChartAxis,
    formatChartBadge,
    formatEnergyTooltip
} from '../../charts/chart-formatters.js';
import { CHART_COLORS, createCartesianChartOptions } from '../../charts/chart-theme.js';

const SERIES_COLORS = Object.freeze({
    average: CHART_COLORS.average,
    normal: CHART_COLORS.electricity.normal,
    offPeak: CHART_COLORS.electricity.offPeak,
    rushHour: CHART_COLORS.electricity.rushHour,
    yesterday: '#95a5a6'
});

const LINE_SERIES = new Set(['average', 'yesterday']);

export const electricityBarTotalLabelsPlugin = {
    id: 'electricityBarTotalLabels',
    afterDatasetsDraw(chart, _, options) {
        const context = chart.ctx;
        const chartArea = chart.chartArea;
        const barDatasets = chart.data.datasets
            .map((dataset, datasetIndex) => ({
                dataset,
                meta: chart.getDatasetMeta(datasetIndex)
            }))
            .filter(({ dataset, meta }) => dataset.type === 'bar' && !meta.hidden);

        if (!barDatasets.length) {
            return;
        }

        context.save();
        context.font = `700 ${options.fontSize || 11}px Inter, sans-serif`;
        context.textAlign = 'center';
        context.textBaseline = 'middle';

        chart.data.labels.forEach((_, dataIndex) => {
            const bars = barDatasets
                .map(({ dataset, meta }) => ({
                    element: meta.data[dataIndex],
                    value: Number(dataset.data[dataIndex]) || 0
                }))
                .filter(({ element, value }) => element && value > 0);

            if (!bars.length) {
                return;
            }

            const total = bars.reduce((sum, { value }) => sum + value, 0);
            const topY = Math.min(...bars.map(({ element }) => element.y));
            const stackHeight = chartArea.bottom - topY;

            if (total <= 0 || stackHeight < 28) {
                return;
            }

            const label = formatChartBadge(total);
            const anchor = bars[0].element;
            const paddingX = 6;
            const badgeHeight = 18;
            const badgeWidth = context.measureText(label).width + paddingX * 2;
            const badgeX = anchor.x - badgeWidth / 2;
            const badgeY = Math.max(chartArea.top + 4, topY + 5);

            context.fillStyle = 'rgba(100, 116, 139, 0.82)';
            context.beginPath();
            context.roundRect(badgeX, badgeY, badgeWidth, badgeHeight, 4);
            context.fill();

            context.fillStyle = '#ffffff';
            context.fillText(label, anchor.x, badgeY + badgeHeight / 2);
        });

        context.restore();
    }
};

function toDataset(series) {
    const isLine = LINE_SERIES.has(series.key) || series.type === 'line';
    const color = SERIES_COLORS[series.key] || CHART_COLORS.text;

    if (isLine) {
        return {
            type: 'line',
            label: series.label,
            data: series.values || [],
            borderColor: color,
            backgroundColor: color,
            borderDash: series.key === 'average' ? [6, 5] : [],
            borderWidth: 3,
            fill: false,
            order: 0,
            pointHoverRadius: 5,
            pointRadius: 0,
            stack: `line-${series.key}`,
            tension: 0.35
        };
    }

    return {
        type: 'bar',
        label: series.label,
        data: series.values || [],
        backgroundColor: color,
        borderColor: color,
        borderRadius: 2,
        borderSkipped: false,
        borderWidth: 0,
        categoryPercentage: 0.8,
        maxBarThickness: 38,
        order: 1,
        stack: 'consumption'
    };
}

export function buildElectricityChartConfig({
    labels,
    periodType,
    series,
    isLargePresentation = false
}) {
    const options = createCartesianChartOptions({
        isLargePresentation,
        showLegend: true,
        yTitle: 'Energy (kWh)'
    });

    options.scales.x.stacked = true;
    options.scales.y.stacked = true;
    options.scales.y.ticks.callback = (value) => formatChartAxis(value);
    options.plugins.legend.position = 'bottom';
    options.plugins.legend.labels = {
        boxHeight: 10,
        boxWidth: 18,
        color: CHART_COLORS.text,
        font: { size: isLargePresentation ? 13 : 12, weight: '600' },
        usePointStyle: true
    };
    options.plugins.tooltip.callbacks = {
        label: (context) => ` ${context.dataset.label}: ${formatEnergyTooltip(context.parsed.y)}`
    };
    options.plugins.electricityBarTotalLabels = {
        fontSize: isLargePresentation ? 12 : 11
    };

    return {
        type: 'bar',
        data: {
            labels,
            datasets: (series || []).map(toDataset)
        },
        options,
        plugins: periodType === 'month' ? [electricityBarTotalLabelsPlugin] : []
    };
}

export function createElectricityCharts({
    ChartConstructor = globalThis.Chart,
    documentRef = globalThis.document
} = {}) {
    const factory = createChartJsFactory({
        ChartConstructor,
        documentRef
    });

    function render(key, target, config) {
        return factory.create(key, target, config);
    }

    return {
        destroyAll: factory.destroyAll,
        renderMonth: ({ labels, series, isLargePresentation }) =>
            render(
                'popup-electric-month',
                'popup-electric-month-chart',
                buildElectricityChartConfig({
                    labels,
                    periodType: 'month',
                    series,
                    isLargePresentation
                })
            ),
        renderToday: ({ labels, series, isLargePresentation }) =>
            render(
                'popup-electric-today',
                'popup-electric-today-chart',
                buildElectricityChartConfig({
                    labels,
                    periodType: 'today',
                    series,
                    isLargePresentation
                })
            )
    };
}
