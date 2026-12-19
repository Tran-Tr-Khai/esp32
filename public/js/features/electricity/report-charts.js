import { CHART_COLORS, createCartesianChartOptions, withAlpha } from '../../charts/chart-theme.js';
import { selectNonOverlappingChartLabels } from '../../charts/chart-label-layout.js';
import { formatNumber } from '../../core/number-formatters.js';

export function createKwhDonutConfig(items, colorMap, total) {
    const safeItems = (items || []).filter(
        (item) => item?.location && Number(item.monthly_kwh || 0) > 0
    );

    return {
        type: 'doughnut',
        data: {
            labels: safeItems.map((item) => item.location),
            datasets: [
                {
                    data: safeItems.map((item) => Number(item.monthly_kwh || 0)),
                    backgroundColor: safeItems.map((item) =>
                        withAlpha(colorMap[item.location] || CHART_COLORS.text, 0.8)
                    ),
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
                donutCenterText: { display: false, label: '', value: '' },
                legend: { display: false, labels: { color: CHART_COLORS.text } },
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
        const options = pluginOptions || chart?.options?.plugins?.donutCenterText;
        if (!chartArea || !options?.display) return;

        const lines =
            Array.isArray(options.lines) && options.lines.length
                ? options.lines
                : [options.label, options.value].filter(Boolean);
        if (!lines.length) return;

        const centerX = (chartArea.left + chartArea.right) / 2;
        const centerY = (chartArea.top + chartArea.bottom) / 2;
        const primarySize = options.primaryFontSize || 16;
        const secondarySize = options.secondaryFontSize || 12;
        const lineGap = options.lineGap || 2;

        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#111827';

        if (lines.length === 1) {
            ctx.font = `700 ${primarySize}px Inter, sans-serif`;
            ctx.fillText(lines[0], centerX, centerY);
            ctx.restore();
            return;
        }

        const totalHeight = secondarySize + primarySize + lineGap * (lines.length - 1);
        let currentY = centerY - totalHeight / 2 + secondarySize / 2;
        lines.forEach((line, index) => {
            const size = index === 0 ? secondarySize : primarySize;
            ctx.font = `${index === 0 ? 600 : 700} ${size}px Inter, sans-serif`;
            ctx.fillText(line, centerX, currentY);
            currentY += size + lineGap;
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
        if (!meta || meta.hidden || !Array.isArray(meta.data) || !dataset) return;

        ctx.save();
        ctx.fillStyle = CHART_COLORS.text;
        ctx.font = '600 11px Inter, sans-serif';
        ctx.textBaseline = 'middle';
        meta.data.forEach((bar, index) => {
            const value = Number(dataset.data?.[index] || 0);
            if (value <= 0) return;

            const { x, y } = bar.tooltipPosition();
            const rightEdge = Number.isFinite(chart.chartArea?.right)
                ? chart.chartArea.right
                : x + 120;
            const text = `${formatNumber(value, { maximumFractionDigits: 1 })} kWh`;
            const fits = x + 10 <= rightEdge - 4;
            ctx.textAlign = fits ? 'left' : 'right';
            ctx.fillText(text, fits ? x + 10 : rightEdge - 4, y);
        });
        ctx.restore();
    }
};

export const stackedTotalLabelsPlugin = {
    id: 'stackedTotalLabels',
    afterDatasetsDraw(chart, _args, pluginOptions) {
        const { ctx } = chart;
        const formatValue =
            pluginOptions?.formatValue || ((value) => `${Math.round(Number(value || 0) / 1000)}k`);
        const barMetas = chart.getSortedVisibleDatasetMetas().filter((meta) => meta.type === 'bar');
        if (!barMetas.length) return;

        ctx.save();
        ctx.font = '700 10px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        (chart.data.labels || []).forEach((_, index) => {
            let total = 0;
            let anchor = null;
            barMetas.forEach((meta) => {
                const value = Number(meta.dataset?.data?.[index] || 0);
                if (value <= 0) return;
                total += value;
                const element = meta.data?.[index];
                if (element && (!anchor || element.y < anchor.y)) anchor = element;
            });

            if (!anchor || total <= 0) return;
            const { x } = anchor;
            const top = Number(anchor.y || 0);
            const base = Number(anchor.base || 0);
            const barHeight = Math.abs(base - top);
            const y =
                barHeight > 18
                    ? top + barHeight / 2
                    : Math.max(Number(chart.chartArea?.top || 0) + 10, top - 6);
            ctx.fillStyle = barHeight > 18 ? '#ffffff' : CHART_COLORS.text;
            ctx.fillText(formatValue(total), x, y);
        });
        ctx.restore();
    }
};

export const trendTotalLabelsPlugin = {
    id: 'trendTotalLabels',
    afterDatasetsDraw(chart, _args, pluginOptions) {
        const { ctx } = chart;
        chart.$trendTotalLabelBoxes = [];
        const barMetas = chart
            .getSortedVisibleDatasetMetas()
            .filter((meta) => meta.type === 'bar' && !meta.hidden && Array.isArray(meta.data));
        if (!barMetas.length) return;
        const dataset = barMetas[0].dataset;

        const formatValue =
            pluginOptions?.formatValue || ((value) => `${Math.round(Number(value || 0) / 1000)}k`);
        const minValue = Number.isFinite(pluginOptions?.minValue) ? pluginOptions.minValue : 0;
        const smallBarThreshold = Number.isFinite(pluginOptions?.smallBarThreshold)
            ? pluginOptions.smallBarThreshold
            : 18;
        const smallBarOffset = Number.isFinite(pluginOptions?.smallBarOffset)
            ? pluginOptions.smallBarOffset
            : 6;

        ctx.save();
        ctx.font = '700 11px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        const candidates = [];
        (chart.data.labels || []).forEach((_, index) => {
            const bars = barMetas
                .map((meta) => ({
                    bar: meta.data?.[index],
                    value: Number(meta.dataset?.data?.[index] || 0)
                }))
                .filter(({ bar, value }) => bar && Number.isFinite(value) && value > 0);
            const value = bars.reduce((total, item) => total + item.value, 0);
            if (value <= minValue) return;

            const bar = bars.reduce(
                (topBar, item) =>
                    !topBar || Number(item.bar.y || 0) < Number(topBar.y || 0) ? item.bar : topBar,
                null
            );
            const bottomBar = bars.reduce(
                (lowestBar, item) =>
                    !lowestBar || Number(item.bar.y || 0) > Number(lowestBar.y || 0)
                        ? item.bar
                        : lowestBar,
                null
            );
            if (!bar) return;

            const text = formatValue(value, index, dataset, chart);
            const base = Number(bottomBar?.base ?? bar.base ?? 0);
            const y = Number(bar.y || 0);
            const top = Math.min(base, y);
            const barHeight = Math.max(0, Math.abs(base - y));
            const labelY =
                barHeight > smallBarThreshold
                    ? top + barHeight * 0.16 + (pluginOptions?.labelOffset || 0)
                    : Math.max(Number(chart.chartArea?.top || 0) + 10, top - smallBarOffset);
            const { x } = bar.tooltipPosition();
            const boxWidth = ctx.measureText(text).width + 12;
            const boxHeight = 18;
            const boxX = x - boxWidth / 2;
            const boxY = labelY - boxHeight / 2;

            candidates.push({
                index,
                text,
                x,
                labelY,
                bounds: {
                    left: boxX,
                    top: boxY,
                    right: boxX + boxWidth,
                    bottom: boxY + boxHeight
                },
                priority: barHeight
            });
        });

        // Keep the tallest bar labels when the chart is too dense to show all.
        const accepted = selectNonOverlappingChartLabels(candidates);
        chart.$trendTotalLabelBoxes = accepted.map((candidate) => candidate.bounds);

        accepted.forEach((candidate) => {
            const { text, x, labelY, bounds } = candidate;
            const { left: boxX, top: boxY, right, bottom } = bounds;
            const boxWidth = right - boxX;
            const boxHeight = bottom - boxY;

            ctx.fillStyle = 'rgba(255, 255, 255, 0.90)';
            ctx.strokeStyle = '#cbd5e1';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(boxX, boxY, boxWidth, boxHeight, 6);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = CHART_COLORS.text;
            ctx.fillText(text, x, labelY + 0.5);
        });
        ctx.restore();
    }
};

export function createKwhRankingBarConfig(labels, values, colors, title) {
    const options = createCartesianChartOptions({ showLegend: false, yTitle: title });
    options.indexAxis = 'y';
    options.interaction = { mode: 'nearest', intersect: true };
    options.scales.x.grid.display = false;
    options.scales.x.ticks.callback = (value) => formatNumber(value);
    options.scales.y.ticks.color = CHART_COLORS.text;
    options.plugins.tooltip.displayColors = false;
    options.plugins.tooltip.callbacks = {
        title: (items) => items?.[0]?.label || '',
        label: (context) => ` ${formatNumber(context.parsed.x, { maximumFractionDigits: 1 })} kWh`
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
