import { createChartJsFactory } from '../../charts/chart-factory.js';
import { formatChartBadge, formatEnergyTooltip } from '../../charts/chart-formatters.js';
import { CHART_COLORS, createCartesianChartOptions } from '../../charts/chart-theme.js';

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

export function buildSolarChartConfig({ type, labels, generation, isLargePresentation = false }) {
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
                buildSolarChartConfig({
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
                buildSolarChartConfig({
                    type: 'line',
                    labels,
                    generation,
                    isLargePresentation
                })
            )
    };
}
