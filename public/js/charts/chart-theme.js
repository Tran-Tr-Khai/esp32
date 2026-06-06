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

export const CHART_EMPTY_STATE = Object.freeze({
    color: '#94a3b8',
    message: 'No data available'
});

export const CHART_TYPOGRAPHY = Object.freeze({
    fontFamily: 'Inter, sans-serif',
    largeAxisFontSize: 13,
    regularAxisFontSize: 11
});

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
                    font: { size: fontSize, weight: '400' },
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
                    font: { size: fontSize, weight: '400' }
                },
                ticks: {
                    color: CHART_COLORS.text,
                    font: { size: fontSize, weight: '600' }
                }
            }
        },
        plugins: {
            legend: { display: showLegend },
            tooltip: {
                backgroundColor: CHART_COLORS.tooltip,
                padding: 12
            }
        }
    };
}
