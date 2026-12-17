import { createChartJsFactory } from '../../charts/chart-factory.js';
import { formatChartBadge, formatEnergyTooltip } from '../../charts/chart-formatters.js';
import {
    CHART_COLORS,
    createCartesianChartOptions,
    chartLegendMarginPlugin,
    withAlpha
} from '../../charts/chart-theme.js';

const POWER_SERIES_COLORS = Object.freeze({
    total: '#94a3b8',
    solar: CHART_COLORS.solar,
    evn: '#60a5fa'
});

function t(value) {
    return globalThis.AppI18n?.t?.(value) || value;
}

function shouldShowCategoryTick(scale, index, itemCount, pixelsPerLabel = 18) {
    const chartWidth = scale.chart?.chartArea?.width || scale.chart?.width || 360;
    const maxVisibleTicks = Math.max(6, Math.floor(chartWidth / pixelsPerLabel));
    const interval = Math.max(1, Math.ceil(itemCount / maxVisibleTicks));

    return index === 0 || index === itemCount - 1 || index % interval === 0;
}

export const solarBarValueLabelsPlugin = {
    id: 'solarBarValueLabels',
    afterDatasetsDraw(chart, _, options) {
        const dataset = chart.data.datasets[0];
        const elements = chart.getDatasetMeta(0).data;
        const context = chart.ctx;

        context.save();
        context.font = `700 ${options.fontSize || 10}px Inter, sans-serif`;
        context.textAlign = 'center';
        context.textBaseline = 'middle';

        elements.forEach((bar, index) => {
            const value = Number(dataset.data[index]);
            const barHeight = Math.abs(bar.base - bar.y);
            if (value <= 0 || barHeight < 24) {
                return;
            }

            const label = formatChartBadge(value);
            const paddingX = 6;
            const badgeHeight = 18;
            const badgeWidth = context.measureText(label).width + paddingX * 2;
            const badgeX = bar.x - badgeWidth / 2;
            const badgeY = bar.y + 5;

            context.fillStyle = 'rgba(100, 116, 139, 0.82)';
            context.beginPath();
            context.roundRect(badgeX, badgeY, badgeWidth, badgeHeight, 4);
            context.fill();

            context.fillStyle = '#ffffff';
            context.fillText(label, bar.x, badgeY + badgeHeight / 2);
        });

        context.restore();
    }
};

function buildSingleSeriesSolarChartConfig({
    type,
    labels,
    generation,
    isLargePresentation = false
}) {
    const options = createCartesianChartOptions({
        isLargePresentation,
        yTitle: 'Generation (kWh)'
    });

    options.plugins.solarBarValueLabels = {
        fontSize: isLargePresentation ? 12 : 10
    };
    options.plugins.tooltip.callbacks = {
        label: (context) => ` ${formatEnergyTooltip(context.parsed.y)}`
    };

    return {
        type,
        data: {
            labels,
            datasets: [
                {
                    label: 'Generation',
                    data: generation,
                    borderColor: CHART_COLORS.solar,
                    backgroundColor:
                        type === 'line' ? 'rgba(255, 193, 7, 0.16)' : 'rgba(255, 193, 7, 0.45)',
                    borderWidth: isLargePresentation ? 2 : 1,
                    borderRadius: type === 'bar' ? 2 : 0,
                    borderSkipped: false,
                    maxBarThickness: isLargePresentation ? 46 : 38,
                    categoryPercentage: 0.8,
                    barPercentage: 0.88,
                    fill: type === 'line',
                    tension: 0.3,
                    pointRadius: 0,
                    pointHoverRadius: 5
                }
            ]
        },
        options,
        plugins: type === 'bar' ? [solarBarValueLabelsPlugin] : []
    };
}

function buildSolarProductionChartConfig({
    labels = [],
    solarUsed = [],
    surplus = [],
    solarTotal = [],
    isLargePresentation = false
} = {}) {
    const options = createCartesianChartOptions({
        isLargePresentation,
        showLegend: true,
        yTitle: 'Energy (kWh)'
    });

    options.scales.x.stacked = true;
    options.scales.y.stacked = true;
    options.scales.x.ticks.autoSkip = false;
    options.scales.x.ticks.maxRotation = 0;
    options.scales.x.ticks.minRotation = 0;
    options.scales.x.ticks.callback = function categoryTick(_value, index) {
        return shouldShowCategoryTick(this, index, labels.length) ? labels[index] || '' : '';
    };
    options.plugins.legend.labels.usePointStyle = true;
    options.plugins.legend.labels.font = { size: isLargePresentation ? 13 : 12, weight: '600' };
    options.plugins.tooltip.backgroundColor = CHART_COLORS.tooltip;
    options.plugins.tooltip.callbacks = {
        afterTitle(items) {
            if (!items.length) {
                return '';
            }

            const index = items[0].dataIndex;
            const total = solarTotal && solarTotal[index] !== undefined ? solarTotal[index] : null;

            if (total === null) {
                return `${t('Total')}: --`;
            }

            return `${t('Total')}: ${Number(total).toLocaleString('vi-VN', {
                minimumFractionDigits: 1,
                maximumFractionDigits: 1
            })} kWh`;
        },
        label(context) {
            const value = Number(context.parsed.y || 0);
            return ` ${t(context.dataset.label)}: ${value.toLocaleString('vi-VN', {
                minimumFractionDigits: 1,
                maximumFractionDigits: 1
            })} kWh`;
        }
    };

    return {
        type: 'bar',
        data: {
            labels,
            datasets: [
                {
                    label: 'Transformer 4',
                    data: solarUsed,
                    backgroundColor: 'rgba(255,193,7,0.45)',
                    borderColor: CHART_COLORS.solar,
                    borderWidth: 1,
                    stack: 'solar'
                },
                {
                    label: 'Transformer 123',
                    data: surplus,
                    backgroundColor: 'rgba(148,163,184,0.35)',
                    borderColor: POWER_SERIES_COLORS.total,
                    borderWidth: 1,
                    stack: 'solar'
                }
            ]
        },
        options,
        plugins: [chartLegendMarginPlugin]
    };
}

function buildSolarPowerChartConfig({
    labels = [],
    total = [],
    solar = [],
    evn = [],
    isLargePresentation = false
} = {}) {
    const options = createCartesianChartOptions({
        isLargePresentation,
        showLegend: true,
        yTitle: 'Power (kW)'
    });

    options.plugins.legend.labels.usePointStyle = true;
    options.plugins.legend.labels.font = { size: isLargePresentation ? 13 : 12, weight: '600' };
    options.plugins.tooltip.backgroundColor = CHART_COLORS.tooltip;
    options.plugins.tooltip.callbacks = {
        label: (context) =>
            ` ${t(context.dataset.label)}: ${Number(context.parsed.y || 0).toLocaleString('vi-VN', {
                minimumFractionDigits: 0,
                maximumFractionDigits: 1
            })} kW`
    };
    options.scales.x.ticks.autoSkip = false;
    options.scales.x.ticks.maxRotation = 0;
    options.scales.x.ticks.minRotation = 0;
    options.scales.x.ticks.callback = function powerTimeTick(_value, index) {
        const label = labels[index] || '';
        if (!String(label).endsWith(':00')) {
            return '';
        }

        const chartWidth = this.chart?.chartArea?.width || this.chart?.width || 360;
        const maxHourTicks = Math.max(4, Math.floor(chartWidth / 54));
        const hourInterval = Math.max(1, Math.ceil(24 / maxHourTicks));
        const hour = Number.parseInt(label.slice(0, 2), 10);

        return hour % hourInterval === 0 ? label : '';
    };
    options.scales.y.ticks.callback = (value) =>
        Number(value).toLocaleString('vi-VN', {
            minimumFractionDigits: 0,
            maximumFractionDigits: 1
        });

    function toLineSeries(label, values, color) {
        return {
            label,
            data: values,
            borderColor: color,
            backgroundColor: withAlpha(color, 0.18),
            borderWidth: 2,
            fill: true,
            tension: 0.25,
            pointRadius: 0,
            pointHoverRadius: 4
        };
    }

    return {
        type: 'line',
        data: {
            labels,
            datasets: [
                toLineSeries('total', total, POWER_SERIES_COLORS.total),
                toLineSeries('solar', solar, POWER_SERIES_COLORS.solar),
                toLineSeries('evn', evn, POWER_SERIES_COLORS.evn)
            ]
        },
        options,
        plugins: [chartLegendMarginPlugin]
    };
}

export function buildSolarChartConfig({ type, labels, generation, isLargePresentation = false }) {
    return buildSingleSeriesSolarChartConfig({ type, labels, generation, isLargePresentation });
}

export function createSolarCharts({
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
        renderMonth: ({ labels, generation, isLargePresentation }) =>
            render(
                'popup-solar-month',
                'popup-sol-month-chart',
                buildSingleSeriesSolarChartConfig({
                    type: 'bar',
                    labels,
                    generation,
                    isLargePresentation
                })
            ),
        renderToday: ({ labels, generation, isLargePresentation }) =>
            render(
                'popup-solar-today',
                'popup-sol-today-chart',
                buildSingleSeriesSolarChartConfig({
                    type: 'line',
                    labels,
                    generation,
                    isLargePresentation
                })
            ),
        renderProduction: ({ labels, solarUsed, surplus, solarTotal, isLargePresentation }) =>
            render(
                'solar-dashboard-production',
                'solar-bar-chart',
                buildSolarProductionChartConfig({
                    labels,
                    solarUsed,
                    surplus,
                    solarTotal,
                    isLargePresentation
                })
            ),
        renderPower5Min: ({ labels, total, solar, evn, isLargePresentation }) =>
            render(
                'solar-dashboard-power',
                'solar-power-5min-chart',
                buildSolarPowerChartConfig({
                    labels,
                    total,
                    solar,
                    evn,
                    isLargePresentation
                })
            )
    };
}
