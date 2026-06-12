import { CHART_COLORS, createCartesianChartOptions, withAlpha } from '../../charts/chart-theme.js';
import { formatNumber } from '../../core/number-formatters.js';

const DEFAULT_PALETTE = ['#2E86AB', '#F39C12', '#8E44AD', '#27AE60', '#E74C3C', '#5D6D7E', '#16A085', '#D35400', '#7D3C98', '#3498DB'];

function sumItemValues(items, key) {
    return (items || []).reduce((total, item) => total + Number(item?.[key] || 0), 0);
}

function isSourceSummaryLocation(location) {
    const value = String(location || '').trim().toLowerCase();
    return value.includes('evn') || value.includes('solar');
}

function isOtherSummaryLocation(location) {
    return String(location || '').trim().toLowerCase() === 'other';
}

export function formatKwh(value) {
    return `${Number(value || 0).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} kWh`;
}

export function buildLocationColorMap(items, { valueKey = 'monthly_kwh' } = {}) {
    const colorMap = {};

    (items || [])
        .slice()
        .sort((left, right) => Number(right?.[valueKey] || 0) - Number(left?.[valueKey] || 0))
        .forEach((item, index) => {
            if (!item || !item.location) return;
            colorMap[item.location] = DEFAULT_PALETTE[index % DEFAULT_PALETTE.length];
        });

    return colorMap;
}

export function buildOtherSummaryLocation(items, { sourceTodayKwh } = {}) {
    const sourceItems = (items || []).filter((item) => item && isSourceSummaryLocation(item.location));
    const regularItems = (items || []).filter(
        (item) => item && item.location && !isSourceSummaryLocation(item.location) && !isOtherSummaryLocation(item.location)
    );

    const monthlyKwh = Math.max(0, sumItemValues(sourceItems, 'monthly_kwh') - sumItemValues(regularItems, 'monthly_kwh'));
    const monthlyCost = Math.max(0, Math.round(sumItemValues(sourceItems, 'monthly_cost') - sumItemValues(regularItems, 'monthly_cost')));
    const sourceTodayTotal = Number(sourceTodayKwh ?? sumItemValues(sourceItems, 'today_kwh'));
    const todayKwh = Math.max(0, sourceTodayTotal - sumItemValues(regularItems, 'today_kwh'));

    return {
        location: 'Other',
        monthly_cost: monthlyCost,
        monthly_kwh: monthlyKwh,
        today_kwh: todayKwh
    };
}

export function createDonutLegendMarkup(items, colorMap, totalValue) {
    const safeItems = (items || [])
        .filter((item) => item && item.location && Number(item.monthly_kwh || 0) > 0);

    const total = Number(totalValue || 0);

    const legendItems = safeItems
        .map((item) => {
            const color = colorMap[item.location] || CHART_COLORS.text;
            const value = Number(item.monthly_kwh || 0);
            const percent = total > 0 ? (value / total) * 100 : 0;

            return `
                <div class="popup-electric-report__donut-legend-item" style="--legend-color: ${color};">
                    <div class="popup-electric-report__donut-legend-main">
                        <span class="popup-electric-report__donut-legend-swatch"></span>
                        <span class="popup-electric-report__donut-legend-name">${item.location}</span>
                    </div>

                    <strong class="popup-electric-report__donut-legend-percent">
                        ${percent.toFixed(1)}%
                    </strong>
                </div>
            `;
        })
        .join('');

    return `
        <div class="popup-electric-report__donut-legend">
            <div class="popup-electric-report__donut-legend-items">
                ${legendItems}
            </div>
        </div>
    `;
}

export function createElectricityReportCardMarkup({
    location,
    color,
    rank,
    monthValue,
    todayValue
}) {
    return createElectricityReportCardInnerHTML({
        location,
        color,
        rank,
        monthValue,
        todayValue
    });
}

export function createElectricityReportCardInnerHTML({
    location,
    color,
    rank,
    monthValue,
    todayValue
}) {
    return `
        <div class="popup-electric-report__card-header">
            <h3 class="popup-electric-report__card-title">${location}</h3>
            ${rank ? `<span class="popup-electric-report__card-pill">${rank}</span>` : ''}
        </div>
        <div class="popup-electric-report__metric">
            <label>Month</label>
            <strong style="color: ${color};">${formatKwh(monthValue)}</strong>
        </div>
        <div class="popup-electric-report__metric">
            <label>Today</label>
            <strong style="color: ${color};">${formatKwh(todayValue)}</strong>
        </div>
    `;
}

export function createElectricityReportCardElement({
    location,
    color,
    rank,
    monthValue,
    todayValue
}) {
    const card = document.createElement('article');
    card.className = 'popup-electric-report__card';
    card.style.borderLeft = `4px solid ${color}`;
    card.innerHTML = createElectricityReportCardInnerHTML({
        location,
        color,
        rank,
        monthValue,
        todayValue
    });
    return card;
}

export function createKwhDonutConfig(items, colorMap, total) {
    const safeItems = (items || [])
        .filter((item) => item && item.location && Number(item.monthly_kwh || 0) > 0);

    return {
        type: 'doughnut',
        data: {
            labels: safeItems.map((item) => item.location),
            datasets: [
                {
                    data: safeItems.map((item) => Number(item.monthly_kwh || 0)),
                    backgroundColor: safeItems.map((item) => withAlpha(colorMap[item.location] || CHART_COLORS.text, 0.8)),
                    borderColor: '#ffffff',
                    borderWidth: 2,
                    hoverOffset: 8
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: '70%',
            plugins: {
                donutCenterText: {
                    display: false,
                    label: '',
                    value: ''
                },
                legend: {
                    display: false,
                    labels: {
                        color: CHART_COLORS.text
                    }
                },
                tooltip: {
                    backgroundColor: CHART_COLORS.tooltip,
                    padding: 12,
                    callbacks: {
                        label(context) {
                            const value = Number(context.parsed) || 0;
                            const percent = total > 0 ? (value / total) * 100 : 0;
                            return ` ${context.label}: ${percent.toFixed(1)}%`;
                        }
                    }
                }
            }
        }
    };
}

export const donutCenterTextPlugin = {
    id: 'donutCenterText',
    afterDraw(chart, _args, pluginOptions) {
        const { ctx, chartArea } = chart;
        const resolvedOptions = pluginOptions || chart?.options?.plugins?.donutCenterText || chart?.options?.plugins?.centerText;
        if (!chartArea || !resolvedOptions?.display) return;

        const centerX = (chartArea.left + chartArea.right) / 2;
        const centerY = (chartArea.top + chartArea.bottom) / 2;
        const lines = Array.isArray(resolvedOptions.lines) && resolvedOptions.lines.length
            ? resolvedOptions.lines
            : [resolvedOptions.label, resolvedOptions.value].filter(Boolean);
        const primaryFontSize = resolvedOptions.primaryFontSize || 16;
        const secondaryFontSize = resolvedOptions.secondaryFontSize || 12;
        const lineGap = resolvedOptions.lineGap || 2;

        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#111827';

        if (lines.length === 0) {
            ctx.restore();
            return;
        }

        if (lines.length === 1) {
            ctx.font = `700 ${primaryFontSize}px Inter, sans-serif`;
            ctx.fillText(lines[0], centerX, centerY);
            ctx.restore();
            return;
        }

        const fonts = lines.map((_, index) =>
            index === 0
                ? `600 ${secondaryFontSize}px Inter, sans-serif`
                : `700 ${primaryFontSize}px Inter, sans-serif`
        );
        const totalHeight = (lines.length - 1) * lineGap + secondaryFontSize + primaryFontSize;
        let currentY = centerY - totalHeight / 2 + secondaryFontSize / 2;

        lines.forEach((line, index) => {
            ctx.font = fonts[index] || `700 ${primaryFontSize}px Inter, sans-serif`;
            ctx.fillText(line, centerX, currentY);
            currentY += (index === 0 ? secondaryFontSize : primaryFontSize) + lineGap;
        });

        ctx.restore();
    }
};

export const barValueLabelsPlugin = {
    id: 'barValueLabels',
    afterDatasetsDraw(chart) {
        const { ctx } = chart;
        const meta = chart.getDatasetMeta(0);
        const dataset = chart.data.datasets?.[0];

        if (!meta || meta.hidden || !Array.isArray(meta.data) || !dataset) {
            return;
        }

        ctx.save();
        ctx.fillStyle = CHART_COLORS.text;
        ctx.font = '600 11px Inter, sans-serif';
        ctx.textBaseline = 'middle';

        meta.data.forEach((bar, index) => {
            const value = Number(dataset.data?.[index] || 0);
            if (value <= 0) {
                return;
            }

            const text = formatKwh(value);
            const { x, y } = bar.tooltipPosition();
            const chartArea = chart.chartArea || {};
            const rightEdge = Number.isFinite(chartArea.right) ? chartArea.right : x + 120;
            const textX = x + 10 <= rightEdge - 4 ? x + 10 : rightEdge - 4;
            const textAlign = x + 10 <= rightEdge - 4 ? 'left' : 'right';

            ctx.textAlign = textAlign;
            ctx.fillText(text, textX, y);
        });

        ctx.restore();
    }
};

export function createKwhRankingBarConfig(labels, values, colors, title) {
    const options = createCartesianChartOptions({
        showLegend: false,
        yTitle: title
    });

    options.indexAxis = 'y';
    options.interaction = { mode: 'nearest', intersect: true };
    options.scales.x.grid.display = false;
    options.scales.x.ticks.callback = (value) => formatNumber(value);
    options.scales.y.ticks.color = CHART_COLORS.text;
    options.plugins.tooltip.displayColors = false;
    options.plugins.tooltip.callbacks = {
        title: (items) => (items?.[0]?.label ? `${items[0].label}` : ''),
        label: (context) => ` ${formatKwh(context.parsed.x)}`
    };

    return {
        type: 'bar',
        data: {
            labels,
            datasets: [
                {
                    label: title,
                    data: values,
                    backgroundColor: values.map((_, index) => withAlpha(colors[index], 0.78)),
                    borderColor: colors,
                    borderWidth: 0,
                    borderRadius: 6,
                    borderSkipped: false,
                    maxBarThickness: 44
                }
            ]
        },
        options,
        plugins: [barValueLabelsPlugin]
    };
}
