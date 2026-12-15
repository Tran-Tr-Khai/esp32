export const CHART_COLORS = Object.freeze({
    average: '#e67e22',
    electricity: Object.freeze({
        normal: '#27AE60',
        offPeak: '#2980B9',
        rushHour: '#C0392B'
    }),
    grid: 'rgba(148, 163, 184, 0.18)',
    solar: '#f59e0b',
    text: '#64748b',
    tooltip: 'rgba(15, 23, 42, 0.92)'
});

export function withAlpha(color, alpha) {
    const normalizedAlpha = Math.max(0, Math.min(1, alpha));

    if (color.startsWith('#')) {
        const hex = color.slice(1);
        const fullHex =
            hex.length === 3
                ? hex
                      .split('')
                      .map((part) => part + part)
                      .join('')
                : hex;

        if (fullHex.length === 6) {
            const r = parseInt(fullHex.slice(0, 2), 16);
            const g = parseInt(fullHex.slice(2, 4), 16);
            const b = parseInt(fullHex.slice(4, 6), 16);
            return `rgba(${r}, ${g}, ${b}, ${normalizedAlpha})`;
        }
    }

    return color;
}

export const CHART_EMPTY_STATE = Object.freeze({
    color: '#94a3b8',
    message: 'No data available'
});

export const CHART_TYPOGRAPHY = Object.freeze({
    fontFamily: 'Inter, sans-serif',
    largeAxisFontSize: 13,
    regularAxisFontSize: 11
});

export const chartLegendMarginPlugin = {
    id: 'chartLegendMargin',
    beforeInit(chart) {
        const originalFit = chart.legend?.fit;

        if (!originalFit) return;

        chart.legend.fit = function fit() {
            originalFit.bind(chart.legend)();
            this.height += 14; // tăng khoảng cách dưới legend
        };
    }
};

export function createCartesianChartOptions({
    isLargePresentation = false,
    yTitle = '',
    showLegend = false
} = {}) {
    const fontSize = isLargePresentation
        ? CHART_TYPOGRAPHY.largeAxisFontSize
        : CHART_TYPOGRAPHY.regularAxisFontSize;

    return {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        scales: {
            x: {
                border: { display: false },
                grid: { display: false },
                ticks: {
                    color: CHART_COLORS.text,
                    font: { size: fontSize, weight: '350' },
                    maxRotation: 0,
                    padding: 8
                }
            },
            y: {
                beginAtZero: true,
                border: { display: false },
                grid: { color: CHART_COLORS.grid },
                title: {
                    display: Boolean(yTitle),
                    text: yTitle,
                    color: CHART_COLORS.text,
                    font: { size: fontSize, weight: '350' }
                },
                ticks: {
                    color: CHART_COLORS.text,
                    font: { size: fontSize, weight: '350' }
                }
            }
        },
        plugins: {
            legend: {
                display: showLegend,
                position: 'top',
                align: 'center',
                labels: {
                    // Giảm từ 16 xuống 8 để legend gọn hơn, đỡ chiếm chiều cao
                    padding: 8,
                    boxHeight: 10,
                    boxWidth: 18,
                    usePointStyle: true,
                    color: CHART_COLORS.text,
                    font: { size: 12, weight: '600' }
                }
            },
            tooltip: {
                backgroundColor: CHART_COLORS.tooltip,
                padding: 12
            }
        }
    };
}
