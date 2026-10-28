import { createChartJsFactory } from '../../charts/chart-factory.js';
import {
    CHART_COLORS,
    chartLegendMarginPlugin,
    createCartesianChartOptions,
    withAlpha
} from '../../charts/chart-theme.js';
import { toLocalMonthKey } from '../../core/date-formatters.js';
import { createElectricityApiClient } from './api-client.js';
import { createSolarApiClient } from '../solar/solar-api-client.js';
import { extractSolarBarValues, formatKwh } from './report-transformers.js';
import {
    buildMonthlyDayBalanceSeries,
    buildMonthlyCostOverview,
    buildMonthlyOverview,
    buildMonthlyYearBalanceSeries
} from './cost-analytics-calculator.js';
import { createKwhDonutConfig, donutCenterTextPlugin } from './report-charts.js';
import {
    buildYearMonthKey,
    MONTH_LABELS_LONG,
    getCurrentYearMonthParts,
    populateMonthSelect,
    populateYearSelect
} from './period-controls.js';

const charts = createChartJsFactory();
const electricityApi = createElectricityApiClient();
const solarApi = createSolarApiClient();

const SOLAR_COLOR = '#dfba43';
const EVN_COLOR = '#5b8fd1';

const state = {
    started: false,
    monthKey: '',
    unit: 'vnd',
    refreshToken: 0
};

function getEl(id) {
    return document.getElementById(id);
}

function formatCurrency(value) {
    try {
        return new Intl.NumberFormat('vi-VN', {
            style: 'currency',
            currency: 'VND',
            maximumFractionDigits: 0
        }).format(Math.round(Number(value || 0)));
    } catch (error) {
        return `${Math.round(Number(value || 0)).toLocaleString('vi-VN')} VND`;
    }
}

function formatValueByUnit(value, unit) {
    return unit === 'vnd' ? formatCurrency(value) : formatKwh(value);
}

function setNoData(containerId, message) {
    const container = getEl(containerId);
    if (!container) {
        return;
    }

    charts.destroy(containerId);
    const emptyState = document.createElement('div');
    emptyState.className = 'cost-analytics-empty-state';
    emptyState.textContent = message;
    container.replaceChildren(emptyState);
}

function getSelectedUnit() {
    return getEl('cost-analytics-unit')?.value || state.unit || 'kwh';
}

function prepareCanvas(containerId, canvasId) {
    const container = getEl(containerId);
    if (!container) {
        return null;
    }

    const canvas = document.createElement('canvas');
    canvas.id = canvasId;
    container.replaceChildren(canvas);
    return canvas;
}

function createDayModeChartOptions(unit) {
    const isKwh = unit !== 'vnd';
    const valueTitle = isKwh ? 'Energy (kWh)' : 'Cost (VND)';
    const options = createCartesianChartOptions({
        showLegend: true,
        yTitle: valueTitle
    });

    options.scales.x.stacked = true;
    options.scales.y.stacked = true;
    options.scales.x.title = {
        display: true,
        text: 'Day of Month',
        color: CHART_COLORS.text
    };
    options.scales.y.title = {
        display: true,
        text: valueTitle,
        color: CHART_COLORS.text
    };
    options.scales.x.grid = {
        display: false
    };
    options.scales.y.beginAtZero = true;
    options.plugins.tooltip.callbacks = {
        label: (context) =>
            ` ${context.dataset.label}: ${isKwh ? formatKwh(context.parsed.y) : formatCurrency(context.parsed.y)}`
    };
    options.layout = {
        padding: {
            top: 6,
            bottom: 4
        }
    };

    return options;
}

function createSplitLegendItemForUnit(label, value, color, unit) {
    const item = document.createElement('div');
    item.className = 'cost-analytics-legend-item';
    item.style.setProperty('--legend-color', color);

    const main = document.createElement('div');
    main.className = 'cost-analytics-legend-item__main';
    const swatch = document.createElement('span');
    swatch.className = 'cost-analytics-legend-item__swatch';
    const labelElement = document.createElement('span');
    labelElement.className = 'cost-analytics-legend-item__label';
    labelElement.textContent = label;
    main.append(swatch, labelElement);

    const valueElement = document.createElement('div');
    valueElement.className = 'cost-analytics-legend-item__value';
    valueElement.textContent = formatValueByUnit(value, unit);
    item.append(main, valueElement);
    return item;
}

function createDonutPercentLabelsPlugin() {
    return {
        id: 'donutPercentLabels',
        afterDatasetsDraw(chart) {
            const dataset = chart.data.datasets?.[0];
            const meta = chart.getDatasetMeta(0);
            const total = (dataset?.data || []).reduce((sum, value) => sum + Number(value || 0), 0);

            if (!meta || meta.hidden || !Array.isArray(meta.data) || !total) {
                return;
            }

            const { ctx } = chart;
            ctx.save();
            ctx.font = '700 13px Inter, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = '#ffffff';

            meta.data.forEach((arc, index) => {
                const value = Number(dataset?.data?.[index] || 0);
                if (value <= 0) {
                    return;
                }

                const percent = (value / total) * 100;
                const angle = (Number(arc.startAngle || 0) + Number(arc.endAngle || 0)) / 2;
                const outerRadius = Number(arc.outerRadius || 0);
                const innerRadius = Number(arc.innerRadius || 0);
                const radius = innerRadius + (outerRadius - innerRadius) * 0.5;
                const x = Number(arc.x || 0) + Math.cos(angle) * radius;
                const y = Number(arc.y || 0) + Math.sin(angle) * radius;
                const text = `${percent.toFixed(0)}%`;

                ctx.fillText(text, x, y);
            });

            ctx.restore();
        }
    };
}

function renderMonthlyDailyBalance(monthDayBalance, monthKey, unit) {
    const containerId = 'cost-analytics-hourly-chart';
    const badge = getEl('cost-analytics-hourly-badge');

    if (!monthDayBalance.totalConsumptionKwh || monthDayBalance.totalConsumptionKwh <= 0) {
        setNoData(containerId, 'No daily data available for the selected month');
        return;
    }

    if (badge) {
        const [yearText, monthText] = String(monthKey || '').split('-');
        badge.textContent = monthText && yearText ? `${monthText}/${yearText}` : '';
    }

    prepareCanvas(containerId, 'cost-analytics-hourly-chart-canvas');
    const isKwh = unit !== 'vnd';
    const solarValues = isKwh
        ? monthDayBalance.solarCoverageDailyKwh
        : monthDayBalance.solarCoverageDailyCostVnd;
    const evnValues = isKwh
        ? monthDayBalance.estimatedEvnDailyKwh
        : monthDayBalance.estimatedEvnDailyCostVnd;
    const maxDailyValue = isKwh ? monthDayBalance.maxDailyKwh : monthDayBalance.maxDailyCostVnd;
    const options = createDayModeChartOptions(unit);
    options.scales.y.suggestedMax = Math.max(1, Number(maxDailyValue || 0) * 1.18);
    options.datasets = {
        bar: {
            barPercentage: 0.58,
            categoryPercentage: 0.78,
            maxBarThickness: 38,
            borderRadius: 5
        }
    };

    charts.create('cost-analytics-hourly-chart', 'cost-analytics-hourly-chart-canvas', {
        type: 'bar',
        data: {
            labels: monthDayBalance.labels,
            datasets: [
                {
                    type: 'bar',
                    label: 'Solar',
                    data: solarValues,
                    backgroundColor: withAlpha(SOLAR_COLOR, 0.82),
                    borderColor: SOLAR_COLOR,
                    borderWidth: 0,
                    borderRadius: 4,
                    borderSkipped: false,
                    stack: 'day'
                },
                {
                    type: 'bar',
                    label: 'Estimated EVN',
                    data: evnValues,
                    backgroundColor: withAlpha(EVN_COLOR, 0.84),
                    borderColor: EVN_COLOR,
                    borderWidth: 0,
                    borderRadius: 4,
                    borderSkipped: false,
                    stack: 'day'
                }
            ]
        },
        options,
        plugins: [chartLegendMarginPlugin]
    });
}

function createMonthHistoryChartOptions(unit) {
    const isKwh = unit !== 'vnd';
    const options = createCartesianChartOptions({
        showLegend: true,
        yTitle: isKwh ? 'Energy (kWh)' : 'Cost (VND)'
    });

    options.scales.x.stacked = true;
    options.scales.y.stacked = true;
    options.scales.x.title = {
        display: true,
        text: 'Month',
        color: CHART_COLORS.text
    };
    options.scales.y.title = {
        display: true,
        text: isKwh ? 'Energy (kWh)' : 'Cost (VND)',
        color: CHART_COLORS.text
    };
    options.scales.x.grid = {
        display: false
    };
    options.scales.y.beginAtZero = true;
    options.plugins.tooltip.callbacks = {
        label: (context) =>
            ` ${context.dataset.label}: ${isKwh ? formatKwh(context.parsed.y) : formatCurrency(context.parsed.y)}`
    };
    options.layout = {
        padding: {
            top: 6,
            bottom: 4
        }
    };

    return options;
}

function createMonthWebDifferenceLabelsPlugin(actualValues, diffValues) {
    return {
        id: 'monthWebDifferenceLabels',
        afterDatasetsDraw(chart) {
            const lineMeta = chart.getDatasetMeta(2);
            if (!lineMeta || lineMeta.hidden || !Array.isArray(lineMeta.data)) {
                return;
            }

            const { ctx } = chart;
            ctx.save();
            ctx.font = '700 11px Inter, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';

            lineMeta.data.forEach((point, index) => {
                const actual = Number(actualValues?.[index]);
                const diffPct = Number(diffValues?.[index]);

                if (!Number.isFinite(actual) || actual <= 0 || !Number.isFinite(diffPct)) {
                    return;
                }

                const color = diffPct >= 0 ? '#dc2626' : '#16a34a';
                const text = `${diffPct >= 0 ? '+' : ''}${diffPct.toFixed(0)}%`;
                const { x, y } = point.tooltipPosition();
                ctx.fillStyle = color;
                ctx.fillText(text, x, Math.max((chart.chartArea?.top || 0) + 10, y - 18));
            });

            ctx.restore();
        }
    };
}

function renderMonthHistory(yearBalance, unit) {
    const containerId = 'cost-analytics-month-chart';
    const badge = getEl('cost-analytics-month-badge');

    if (!yearBalance || !Array.isArray(yearBalance.labels) || yearBalance.labels.length === 0) {
        setNoData(containerId, 'No monthly data available for the selected year');
        return;
    }

    if (badge) {
        badge.textContent = yearBalance.yearLabel || String(new Date().getFullYear());
    }

    prepareCanvas(containerId, 'cost-analytics-month-chart-canvas');
    const isKwh = unit !== 'vnd';
    const options = createMonthHistoryChartOptions(unit);
    const solarValues = isKwh ? yearBalance.solarKwh : yearBalance.solarCost;
    const evnValues = isKwh ? yearBalance.evnKwh : yearBalance.evnCost;
    const webBaseValues = Array.isArray(yearBalance.evnWebMonthlyCosts)
        ? yearBalance.evnWebMonthlyCosts
        : [];
    const webValues = isKwh
        ? []
        : webBaseValues.map((value, index) => {
              const solar = Number(solarValues?.[index] || 0);
              return Number.isFinite(value) ? value + solar : null;
          });
    const webDiffValues = Array.isArray(yearBalance.evnWebDiffPct) ? yearBalance.evnWebDiffPct : [];
    const showWebLine = !isKwh && webValues.some((value) => Number.isFinite(value));

    options.datasets = {
        bar: {
            barPercentage: 0.55,
            categoryPercentage: 0.8,
            maxBarThickness: 32,
            borderRadius: 4
        }
    };

    if (!isKwh) {
        options.datasets.line = {
            tension: 0.35,
            borderWidth: 2,
            pointRadius: 4,
            pointHoverRadius: 5,
            pointBorderWidth: 2,
            fill: false
        };
        options.plugins.tooltip.callbacks = {
            label: (context) => {
                const label = context.dataset.label || '';
                const value = context.parsed.y;
                if (context.dataset.type === 'line') {
                    const estimated = Number(evnValues?.[context.dataIndex] || 0);
                    const actual = Number(
                        (context.dataset.tooltipValues?.[context.dataIndex] ?? value) || 0
                    );
                    const diffPct = estimated > 0 ? ((actual - estimated) / estimated) * 100 : 0;
                    return ` ${label}: ${formatCurrency(actual)} (${diffPct >= 0 ? '+' : ''}${diffPct.toFixed(0)}%)`;
                }

                return ` ${label}: ${formatCurrency(value)}`;
            }
        };
    }

    const datasets = [
        {
            type: 'bar',
            label: 'Solar',
            data: solarValues,
            backgroundColor: withAlpha(SOLAR_COLOR, 0.82),
            borderColor: SOLAR_COLOR,
            borderWidth: 0,
            borderRadius: 4,
            borderSkipped: false,
            stack: 'month'
        },
        {
            type: 'bar',
            label: 'Estimated EVN',
            data: evnValues,
            backgroundColor: withAlpha(EVN_COLOR, 0.84),
            borderColor: EVN_COLOR,
            borderWidth: 0,
            borderRadius: 4,
            borderSkipped: false,
            stack: 'month'
        }
    ];

    if (showWebLine) {
        datasets.push({
            type: 'line',
            label: 'EVN web total',
            data: webValues,
            tooltipValues: webBaseValues,
            borderColor: '#94a3b8',
            pointBackgroundColor: (context) => {
                return '#64748b';
            },
            pointBorderColor: (context) => {
                return '#64748b';
            },
            pointHoverBackgroundColor: '#ffffff',
            pointHoverBorderColor: '#64748b',
            pointRadius: 3,
            pointHoverRadius: 4,
            borderWidth: 1.25,
            fill: false,
            tension: 0.35,
            yAxisID: 'y',
            spanGaps: true
        });
    }

    charts.create('cost-analytics-month-chart', 'cost-analytics-month-chart-canvas', {
        type: 'bar',
        data: {
            labels: yearBalance.labels,
            datasets
        },
        options,
        plugins: [
            chartLegendMarginPlugin,
            ...(showWebLine
                ? [createMonthWebDifferenceLabelsPlugin(webBaseValues, webDiffValues)]
                : [])
        ]
    });
}

function renderMonthlySplit(monthOverview, unit) {
    const container = getEl('cost-analytics-solar-chart');
    const legend = getEl('cost-analytics-solar-legend');

    if (!container || !legend) {
        return;
    }

    const isKwh = unit !== 'vnd';
    const totalValue = isKwh ? monthOverview.totalConsumptionKwh : monthOverview.totalCostVnd;
    const solarValue = isKwh ? monthOverview.solarCoverageKwh : monthOverview.solarCostVnd;
    const evnValue = isKwh ? monthOverview.estimatedEvnKwh : monthOverview.estimatedEvnCostVnd;

    if (totalValue <= 0) {
        legend.replaceChildren();
        setNoData(
            'cost-analytics-solar-chart',
            isKwh ? 'No monthly consumption data available' : 'No monthly cost data available'
        );
        return;
    }

    const items = [
        {
            location: 'Solar',
            monthly_kwh: solarValue
        },
        {
            location: 'Estimated EVN',
            monthly_kwh: evnValue
        }
    ];

    const colorMap = {
        Solar: SOLAR_COLOR,
        'Estimated EVN': EVN_COLOR
    };

    legend.replaceChildren(
        ...items.map((item) =>
            createSplitLegendItemForUnit(
                item.location,
                item.monthly_kwh,
                colorMap[item.location],
                unit
            )
        )
    );

    prepareCanvas('cost-analytics-solar-chart', 'cost-analytics-solar-chart-canvas');
    const config = createKwhDonutConfig(items, colorMap, totalValue);
    config.plugins = [donutCenterTextPlugin, createDonutPercentLabelsPlugin()];
    config.options.cutout = '62%';
    config.options.plugins.donutCenterText = {
        display: true,
        lines: [formatValueByUnit(totalValue, unit)],
        primaryFontSize: 18,
        secondaryFontSize: 12
    };

    charts.create('cost-analytics-solar-chart', 'cost-analytics-solar-chart-canvas', config);
}

function setButtonLoading(isLoading) {
    const button = getEl('cost-analytics-refresh');
    if (!button) {
        return;
    }

    if (!button.dataset.originalHtml) {
        button.dataset.originalHtml = button.innerHTML;
    }

    if (isLoading) {
        button.disabled = true;
        button.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Loading...';
    } else {
        button.disabled = false;
        button.innerHTML = button.dataset.originalHtml || 'Refresh';
    }
}

async function refreshAnalytics() {
    const requestToken = ++state.refreshToken;
    const monthValue = getEl('cost-analytics-month')?.value || '01';
    const yearValue = getEl('cost-analytics-year')?.value || String(new Date().getFullYear());
    const monthKey =
        buildYearMonthKey(yearValue, monthValue) || state.monthKey || toLocalMonthKey();
    const unit = getSelectedUnit();

    state.monthKey = monthKey;
    state.unit = unit;
    setButtonLoading(true);

    try {
        charts.destroyAll();

        const year = Number(monthKey.slice(0, 4));
        const month = Number(monthKey.slice(5, 7));
        const daysInMonth = new Date(year, month, 0).getDate();
        const [
            consumptionMonthResponse,
            solarMonthResponse,
            evnYearHistoryResponse,
            solarYearMonthlyResponse,
            solarDailyResponse
        ] = await Promise.all([
            electricityApi.consumption.month(monthKey),
            solarApi.getMonthlyKpi(year, month),
            electricityApi.kpis.yearlyCost({
                location: 'EVN',
                year
            }),
            solarApi.getProductionChart({ mode: 'monthly', year }),
            solarApi.getProductionChart({ mode: 'daily', year, month })
        ]);
        if (requestToken !== state.refreshToken) return;

        const monthOverview = buildMonthlyOverview({
            yearMonth: monthKey,
            consumptionMonthResponse,
            solarMonthResponse
        });
        const monthCostOverview = buildMonthlyCostOverview({
            yearMonth: monthKey,
            evnYearHistoryResponse,
            solarMonthResponse
        });
        const solarDailyValues = extractSolarBarValues(solarDailyResponse, {
            length: daysInMonth,
            mode: 'daily'
        });
        const monthDayBalance = buildMonthlyDayBalanceSeries({
            consumptionMonthResponse,
            solarDailyValues
        });
        const yearBalance = buildMonthlyYearBalanceSeries({
            evnYearHistoryResponse,
            solarMonthlyResponse: solarYearMonthlyResponse
        });

        const monthLabel = getEl('cost-analytics-month-label');
        if (monthLabel) {
            const [yearText, monthText] = String(monthKey).split('-');
            monthLabel.textContent = `${monthText}/${yearText}`;
        }

        renderMonthlySplit({ ...monthOverview, ...monthCostOverview }, unit);
        renderMonthlyDailyBalance(monthDayBalance, monthKey, unit);
        renderMonthHistory(yearBalance, unit);
    } catch (error) {
        if (requestToken !== state.refreshToken) return;
        console.error('Cost analytics refresh failed:', error);
        const legend = getEl('cost-analytics-solar-legend');
        if (legend) {
            legend.replaceChildren();
        }
        setNoData('cost-analytics-solar-chart', 'Failed to load monthly data');
        setNoData('cost-analytics-hourly-chart', 'Failed to load hourly data');

        setNoData('cost-analytics-month-chart', 'Failed to load monthly data');
    } finally {
        if (requestToken === state.refreshToken) {
            setButtonLoading(false);
        }
    }
}

function bindEvents() {
    getEl('cost-analytics-refresh')?.addEventListener('click', refreshAnalytics);
    const handlePeriodChange = () => {
        refreshAnalytics();
    };
    getEl('cost-analytics-month')?.addEventListener('change', handlePeriodChange);
    getEl('cost-analytics-year')?.addEventListener('change', handlePeriodChange);
    getEl('cost-analytics-unit')?.addEventListener('change', () => {
        refreshAnalytics();
    });
}

function initDefaults() {
    const current = getCurrentYearMonthParts();
    const monthKey = buildYearMonthKey(current.year, current.month) || toLocalMonthKey();
    const monthInput = getEl('cost-analytics-month');
    const yearInput = getEl('cost-analytics-year');
    const unitInput = getEl('cost-analytics-unit');

    populateMonthSelect(monthInput, current.month, {
        monthLabels: MONTH_LABELS_LONG
    });
    populateYearSelect(yearInput, current.year, {
        startYear: current.year - 3,
        endYear: current.year + 1
    });

    state.monthKey =
        buildYearMonthKey(yearInput?.value || current.year, monthInput?.value || current.month) ||
        monthKey;
    if (unitInput && !unitInput.value) {
        unitInput.value = 'vnd';
    }

    state.unit = unitInput?.value || 'vnd';
}

async function start() {
    if (state.started) {
        return;
    }

    state.started = true;
    initDefaults();
    bindEvents();
    await refreshAnalytics();
}

document.addEventListener('DOMContentLoaded', start);
