/**
 * KPI & Cost Dashboard - Frontend Controller
 */

import { createChartJsFactory } from '../../charts/chart-factory.js';
import { CHART_COLORS, CHART_EMPTY_STATE, createCartesianChartOptions, withAlpha, chartLegendMarginPlugin } from '../../charts/chart-theme.js';
import { createApiClient } from '../../core/api-client.js';

const KPI_CONFIG = {
    api: {
        locations: '/electricity/api/pm_locations',
        costSummary: '/electricity/api/kpi/cost_summary',
        hourlyBreakdown: '/electricity/api/kpi/hourly_breakdown',
        monthlyDailyBreakdown: '/electricity/api/kpi/monthly_daily_breakdown',
        yearlyCostHistory: '/electricity/api/kpi/yearly_cost_history'
    },
    colors: {
        rushHour: '#C0392B',
        normal: '#27AE60',
        offPeak: '#2980B9'
    }
};

const api = createApiClient();
const charts = createChartJsFactory();
let currentUnit = 'vnd';

function formatNumber(num) {
    return Math.round(Number(num || 0))
        .toString()
        .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function formatCurrencyVND(value) {
    try {
        return new Intl.NumberFormat('vi-VN', {
            style: 'currency',
            currency: 'VND',
            maximumFractionDigits: 0
        }).format(Math.round(Number(value || 0)));
    } catch (error) {
        return `${formatNumber(value)} VND`;
    }
}

function getSelectedUnit() {
    return document.getElementById('kpi-unit')?.value || 'vnd';
}

function getChartValueKey(unit = currentUnit) {
    return unit === 'kwh' ? 'kwh' : 'cost';
}

function formatAxisValue(unit, value) {
    return unit === 'kwh'
        ? Number(value || 0).toLocaleString('vi-VN', { maximumFractionDigits: 1 })
        : formatNumber(value);
}

function formatTooltipValue(unit, value) {
    return unit === 'kwh'
        ? `${Number(value || 0).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} kWh`
        : formatCurrencyVND(value);
}

async function fetchJson(url) {
    return api.get(url);
}

async function initKPIDashboard() {
    try {
        const locResp = await fetchJson(KPI_CONFIG.api.locations);
        const locSelect = document.getElementById('kpi-location');

        if (locSelect && locResp.locations) {
            locSelect.innerHTML = locResp.locations.map((location) => `<option value="${location}">${location}</option>`).join('');

            const urlLoc = new URLSearchParams(window.location.search).get('location');
            const defaultLoc = urlLoc || 'Workshop 2';
            const hasDefault = Array.from(locSelect.options).some((option) => option.value === defaultLoc);

            if (hasDefault) {
                locSelect.value = defaultLoc;
            } else if (locSelect.options.length > 0) {
                locSelect.selectedIndex = 0;
            }
        }

        const dateInput = document.getElementById('kpi-date');
        if (dateInput) {
            const today = new Date().toISOString().slice(0, 10);
            dateInput.value = today;
            dateInput.max = today;
        }

        document.getElementById('kpi-refresh').addEventListener('click', refreshData);
        await refreshData();
    } catch (error) {
        console.error('Init KPI Dashboard failed:', error);
    }
}

async function refreshData() {
    const location = document.getElementById('kpi-location')?.value;
    const selectedDate = document.getElementById('kpi-date')?.value || new Date().toISOString().slice(0, 10);
    const yearMonth = selectedDate.slice(0, 7);

    if (!location) {
        alert('Please select location');
        return;
    }

    const button = document.getElementById('kpi-refresh');
    const originalHtml = button.innerHTML;
    button.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Loading...';
    button.disabled = true;

    try {
        const [summary, hourlyBreakdown, monthlyDailyBreakdown] = await Promise.all([
            fetchJson(`${KPI_CONFIG.api.costSummary}?location=${encodeURIComponent(location)}&date=${selectedDate}`),
            fetchJson(`${KPI_CONFIG.api.hourlyBreakdown}?location=${encodeURIComponent(location)}&date=${selectedDate}`),
            fetchJson(`${KPI_CONFIG.api.monthlyDailyBreakdown}?location=${encodeURIComponent(location)}&yearMonth=${yearMonth}`)
        ]);

        let yearlyHistory = null;
        try {
            yearlyHistory = await fetchJson(`${KPI_CONFIG.api.yearlyCostHistory}?location=${encodeURIComponent(location)}`);
        } catch (error) {
            console.warn('Yearly cost history fetch error:', error.message);
        }

        currentUnit = getSelectedUnit();
        const isKwh = currentUnit === 'kwh';
        const unitLabel = isKwh ? 'kWh' : 'VND';
        const valueKey = getChartValueKey();

        document.getElementById('kpi-today-cost').textContent = formatAxisValue(currentUnit, isKwh ? summary.todayKwh : summary.today);
        document.getElementById('kpi-period-cost').textContent = formatAxisValue(currentUnit, isKwh ? summary.totalKwh : summary.total);

        const todayUnit = document.getElementById('kpi-today-unit');
        if (todayUnit) todayUnit.textContent = unitLabel;

        const periodUnit = document.getElementById('kpi-period-unit');
        if (periodUnit) periodUnit.textContent = unitLabel;

        document.getElementById('kpi-today-date').textContent = selectedDate;
        document.getElementById('kpi-period-month').textContent = yearMonth;

        const hourlySub = document.getElementById('hourly-subtitle');
        if (hourlySub) hourlySub.textContent = `Date: ${selectedDate}`;

        const dailySub = document.getElementById('monthly-daily-subtitle');
        if (dailySub) dailySub.textContent = `Month: ${yearMonth}`;

        renderHourlyChart(hourlyBreakdown, valueKey);
        renderMonthlyDailyChart(monthlyDailyBreakdown.breakdown || [], valueKey);
        renderYearlyCostHistory(yearlyHistory, valueKey);
    } catch (error) {
        console.error('Refresh data error:', error);
        alert('Error loading data. Please try again.');
    } finally {
        button.innerHTML = originalHtml;
        button.disabled = false;
    }
}

function setNoData(chartKey, container) {
    charts.destroy(chartKey);
    container.innerHTML = `<div class="no-data">${CHART_EMPTY_STATE.message}</div>`;
}

function prepareCanvas(container, canvasId) {
    container.innerHTML = `<canvas id="${canvasId}"></canvas>`;
    return container.querySelector('canvas');
}

function createChartOptions({ yTitle, unit, xTitle = '', stacked = true }) {
    const options = createCartesianChartOptions({
        showLegend: true,
        yTitle
    });

    options.scales.x.stacked = stacked;
    options.scales.x.title = {
        display: Boolean(xTitle),
        text: xTitle,
        color: CHART_COLORS.text
    };
    options.scales.y.stacked = stacked;
    options.scales.y.ticks.callback = (value) => formatAxisValue(unit, value);
    options.plugins.legend.labels = {
        boxHeight: 10,
        boxWidth: 18,
        color: CHART_COLORS.text,
        font: { size: 12, weight: '600' },
        usePointStyle: true
    };
    options.plugins.tooltip.callbacks = {
        label: (context) => ` ${context.dataset.label}: ${formatTooltipValue(unit, context.parsed.y)}`
    };

    return options;
}

function createBarDataset(label, data, color, stack = 'usage') {
    return {
        type: 'bar',
        label,
        data,
        backgroundColor: withAlpha(color, 0.8),
        borderColor: color,
        borderRadius: 2,
        borderSkipped: false,
        borderWidth: 0,
        categoryPercentage: 0.8,
        maxBarThickness: 38,
        order: 1,
        stack
    };
}

function createLineDataset(label, data, color, { dashed = false } = {}) {
    return {
        type: 'line',
        label,
        data,
        borderColor: color,
        backgroundColor: color,
        borderDash: dashed ? [6, 5] : [],
        borderWidth: 3,
        fill: false,
        order: 0,
        pointHoverRadius: 5,
        pointRadius: 0,
        stack: `line-${label}`,
        tension: 0.35
    };
}

function renderHourlyChart(data, valueKey) {
    const container = document.getElementById('hourly-chart');

    if (!data || !data.current || data.current.length === 0) {
        setNoData('hourly-chart', container);
        return;
    }

    const unit = currentUnit;
    const yTitle = unit === 'kwh' ? 'Energy (kWh)' : 'Cost (VND)';
    const hours = Array.from({ length: 24 }, (_, i) => i);
    const offPeakData = Array(24).fill(0);
    const normalData = Array(24).fill(0);
    const rushHourData = Array(24).fill(0);
    const compareLineData = Array(24).fill(0);

    data.current.forEach((item) => {
        const hour = item.hour;
        const value = Number(item[valueKey]) || 0;

        if (item.timeFrame.includes('Off')) {
            offPeakData[hour] += value;
        } else if (item.timeFrame.includes('Rush')) {
            rushHourData[hour] += value;
        } else {
            normalData[hour] += value;
        }
    });

    if (data.compare && data.compare.length > 0) {
        data.compare.forEach((item) => {
            const hour = item.hour;
            compareLineData[hour] += Number(item[valueKey]) || 0;
        });
    }

    prepareCanvas(container, 'hourly-chart-canvas');
    const config = {
        type: 'bar',
        data: {
            labels: hours.map((hour) => `${String(hour).padStart(2, '0')}:00`),
            datasets: [
                createBarDataset('Off-peak', offPeakData, KPI_CONFIG.colors.offPeak),
                createBarDataset('Normal', normalData, KPI_CONFIG.colors.normal),
                createBarDataset('Rush Hour', rushHourData, KPI_CONFIG.colors.rushHour),
                createLineDataset('Yesterday', compareLineData, '#95a5a6')
            ]
        },
        options: createChartOptions({
            unit,
            xTitle: 'Hour of Day',
            yTitle
        }),
        plugins: [chartLegendMarginPlugin]
    };

    charts.create('hourly-chart', 'hourly-chart-canvas', config);
}

function renderMonthlyDailyChart(data, valueKey) {
    const container = document.getElementById('monthly-daily-chart');

    if (!data || data.length === 0) {
        setNoData('monthly-daily-chart', container);
        return;
    }

    const unit = currentUnit;
    const yTitle = unit === 'kwh' ? 'Energy (kWh)' : 'Cost (VND)';
    const dates = [...new Set(data.map((item) => item.date))].sort();
    const offPeakData = Array(dates.length).fill(0);
    const normalData = Array(dates.length).fill(0);
    const rushHourData = Array(dates.length).fill(0);

    data.forEach((item) => {
        const dateIndex = dates.indexOf(item.date);
        if (dateIndex < 0) return;

        const value = Number(item[valueKey]) || 0;
        if (item.timeFrame.includes('Off')) {
            offPeakData[dateIndex] += value;
        } else if (item.timeFrame.includes('Rush')) {
            rushHourData[dateIndex] += value;
        } else {
            normalData[dateIndex] += value;
        }
    });

    const dailyTotals = dates.map((_, index) => offPeakData[index] + normalData[index] + rushHourData[index]);
    const avgVal = dailyTotals.reduce((sum, value) => sum + value, 0) / dailyTotals.length;
    const targetLine = Array(dates.length).fill(avgVal);

    prepareCanvas(container, 'monthly-daily-chart-canvas');
    const config = {
        type: 'bar',
        data: {
            labels: dates.map((date) => date.split('-')[2]),
            datasets: [
                createBarDataset('Off-peak', offPeakData, KPI_CONFIG.colors.offPeak),
                createBarDataset('Normal', normalData, KPI_CONFIG.colors.normal),
                createBarDataset('Rush Hour', rushHourData, KPI_CONFIG.colors.rushHour),
                createLineDataset('Average', targetLine, CHART_COLORS.average, { dashed: true })
            ]
        },
        options: createChartOptions({
            unit,
            xTitle: 'Day of Month',
            yTitle
        }), 
        plugins: [chartLegendMarginPlugin]
    };

    charts.create('monthly-daily-chart', 'monthly-daily-chart-canvas', config);
}

function renderYearlyCostHistory(response, valueKey) {
    const container = document.getElementById('yearly-cost-history-chart');
    if (!container) return;

    const unit = currentUnit;
    const yTitle = unit === 'kwh' ? 'Energy (kWh)' : 'Cost (VND)';

    let lastYearArr = [];
    let currYearArr = [];
    let lastLabel = 'Last Year';
    let currLabel = 'Current Year';

    if (!response) {
        if (window.KPI_MOCK_YEARLY) {
            const gen = (base) =>
                Array.from({ length: 12 }, (_, index) => ({
                    month: index + 1,
                    cost: Math.round(base * (0.6 + Math.random() * 0.8)),
                    kwh: Math.round((base / 2000) * (0.6 + Math.random() * 0.8))
                }));

            response = {
                lastYear: gen(6000000),
                currentYear: gen(8000000),
                lastYearLabel: (new Date().getFullYear() - 1).toString(),
                currentYearLabel: new Date().getFullYear().toString()
            };
        } else {
            setNoData('yearly-cost-history-chart', container);
            return;
        }
    }

    if (Array.isArray(response)) {
        currYearArr = response;
    } else {
        lastYearArr = response.lastYear || response.previousYear || response.last || response.prev || [];
        currYearArr = response.currentYear || response.thisYear || response.current || response.curr || [];
        if (response.lastYearLabel) lastLabel = response.lastYearLabel;
        if (response.currentYearLabel) currLabel = response.currentYearLabel;
    }

    const buildMonthArray = (arr) => {
        const out = Array(12).fill(0);
        if (!Array.isArray(arr)) return out;

        arr.forEach((item) => {
            const month = Number(item.month);
            const value = Number(item[valueKey]) || 0;
            if (month >= 1 && month <= 12) out[month - 1] = value;
        });

        return out;
    };

    const lastVals = buildMonthArray(lastYearArr);
    const currVals = buildMonthArray(currYearArr);
    const labels = Array.from({ length: 12 }, (_, index) => `T${index + 1}`);

    prepareCanvas(container, 'yearly-cost-history-chart-canvas');
    const config = {
        type: 'bar',
        data: {
            labels,
            datasets: [
                createBarDataset(lastLabel, lastVals, '#afb4bbff', lastLabel),
                createBarDataset(currLabel, currVals, '#3b82f6', currLabel)
            ]
        },
        options: createChartOptions({
            unit,
            stacked: false,
            xTitle: 'Month',
            yTitle
        }), 
        plugins: [chartLegendMarginPlugin]
    };

    charts.create('yearly-cost-history-chart', 'yearly-cost-history-chart-canvas', config);
}

document.addEventListener('DOMContentLoaded', initKPIDashboard);
