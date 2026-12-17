import { createChartJsFactory } from '../../charts/chart-factory.js';
import {
    CHART_COLORS,
    createCartesianChartOptions,
    chartLegendMarginPlugin,
    withAlpha
} from '../../charts/chart-theme.js';

function readDesignToken(name, fallback) {
    if (typeof document === 'undefined') return fallback;
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

const SERIES_COLORS = Object.freeze({
    temperature: readDesignToken('--app-color-series-temperature', '#f97316'),
    humidity: readDesignToken('--app-color-series-humidity', '#3b82f6'),
    sound: readDesignToken('--app-color-series-sound', '#64748b'),
    light: readDesignToken('--app-color-series-light', '#eab308')
});

function toEnvironmentDataset({ label, values, colorKey }) {
    const color = SERIES_COLORS[colorKey] || CHART_COLORS.text;

    return {
        type: 'line',
        label,
        data: values || [],
        borderColor: color,
        backgroundColor: withAlpha(color, 0.08),
        pointBorderColor: color,
        borderWidth: 2.6,
        fill: true,
        tension: 0.38,
        pointRadius: 2.5,
        pointHoverRadius: 5,
        pointBorderWidth: 2,
        pointBackgroundColor: '#ffffff'
    };
}

export function buildEnvironmentTrendChartConfig({
    labels = [],
    temperatures = [],
    humidities = [],
    sounds = [],
    lights = [],
    isLargePresentation = false
} = {}) {
    const options = createCartesianChartOptions({
        isLargePresentation,
        showLegend: true,
        yTitle: 'Environment Values'
    });

    options.plugins.legend.align = 'end';
    options.plugins.legend.labels.usePointStyle = true;
    options.plugins.legend.labels.pointStyle = 'circle';
    options.plugins.legend.labels.padding = 18;
    options.plugins.legend.labels.font = { size: 12, weight: '600' };
    options.plugins.tooltip.backgroundColor = 'rgba(74, 66, 60, 0.92)';
    options.plugins.tooltip.cornerRadius = 10;
    options.plugins.tooltip.caretSize = 5;
    options.plugins.tooltip.padding = 12;

    return {
        type: 'line',
        data: {
            labels,
            datasets: [
                toEnvironmentDataset({
                    label: 'Temperature (C)',
                    values: temperatures,
                    colorKey: 'temperature'
                }),
                toEnvironmentDataset({
                    label: 'Humidity (%)',
                    values: humidities,
                    colorKey: 'humidity'
                }),
                toEnvironmentDataset({
                    label: 'Sound (dB)',
                    values: sounds,
                    colorKey: 'sound'
                }),
                toEnvironmentDataset({
                    label: 'Light (Lux)',
                    values: lights,
                    colorKey: 'light'
                })
            ]
        },
        options,
        plugins: [chartLegendMarginPlugin]
    };
}

export function createEnvironmentCharts({
    ChartConstructor = globalThis.Chart,
    documentRef = globalThis.document
} = {}) {
    const factory = createChartJsFactory({
        ChartConstructor,
        documentRef
    });

    return {
        destroyAll: factory.destroyAll,
        renderTrend({
            chartId = 'chartjs-dashboard-line',
            labels = [],
            temperatures = [],
            humidities = [],
            sounds = [],
            lights = [],
            isLargePresentation = false
        } = {}) {
            return factory.create(
                'environment-trend',
                chartId,
                buildEnvironmentTrendChartConfig({
                    labels,
                    temperatures,
                    humidities,
                    sounds,
                    lights,
                    isLargePresentation
                })
            );
        }
    };
}
