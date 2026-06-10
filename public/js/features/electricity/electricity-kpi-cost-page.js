/**
 * KPI & Cost Dashboard - Frontend Controller
 */

import { createChartJsFactory } from '../../charts/chart-factory.js';
import { createCartesianChartOptions, CHART_COLORS } from '../../charts/chart-theme.js';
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
        rushHour: '#C0392B', // Đỏ trầm (Brick Red) - Cảnh báo nhưng không chói
        normal:   '#27AE60', // Xanh lá đậm (Nephritis) - Ổn định
        offPeak:  '#2980B9'  // Xanh dương trầm (Belize Hole) - Nhẹ nhàng
    }
};

const api = createApiClient();
const charts = createChartJsFactory();
let currentUnit = 'vnd';

// Utility: Format number with commas
function formatNumber(num) {
    return Math.round(num).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

// Utility: Format currency in Vietnamese locale (VND)
function formatCurrencyVND(value) {
    try {
        return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(Math.round(value));
    } catch (err) {
        // Fallback
        return formatNumber(value) + ' ₫';
    }
}

// Utility: Fetch JSON
async function fetchJson(url) {
    return api.get(url);
}

// Initialize dashboard
async function initKPIDashboard() {
    try {
        // Populate location dropdown
        const locResp = await fetchJson(KPI_CONFIG.api.locations);
        const locSelect = document.getElementById('kpi-location');
        if (locSelect && locResp.locations) {
            locSelect.innerHTML = locResp.locations.map(l => `<option value="${l}">${l}</option>`).join('');

            // Set default location from URL query param, fallback to 'Workshop 2'
            const urlLoc = new URLSearchParams(window.location.search).get('location');
            const defaultLoc = urlLoc || 'Workshop 2';
            const hasDefault = Array.from(locSelect.options).some(o => o.value === defaultLoc);
            if (hasDefault) {
                locSelect.value = defaultLoc;
            } else if (locSelect.options.length > 0) {
                locSelect.selectedIndex = 0;
            }
        }

        // Initialize date picker to today
        const dateInput = document.getElementById('kpi-date');
        if (dateInput) {
            const today = new Date().toISOString().slice(0, 10);
            dateInput.value = today;
            dateInput.max = today;
        }

        // Wire up refresh button
        document.getElementById('kpi-refresh').addEventListener('click', refreshData);

        // Load initial data
        await refreshData();
    } catch (err) {
        console.error('Init KPI Dashboard failed:', err);
    }
}

// Refresh all data based on selected date
async function refreshData() {
    const location = document.getElementById('kpi-location').value;
    const selectedDate = document.getElementById('kpi-date').value || new Date().toISOString().slice(0, 10);
    const yearMonth = selectedDate.slice(0, 7);

    if (!location) {
        alert('Please select location');
        return;
    }

    const btn = document.getElementById('kpi-refresh');
    const originalHtml = btn.innerHTML;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Loading...';
    btn.disabled = true;

    try {
        const [summary, hourlyBreakdown, monthlyDailyBreakdown] = await Promise.all([
            fetchJson(`${KPI_CONFIG.api.costSummary}?location=${encodeURIComponent(location)}&date=${selectedDate}`),
            fetchJson(`${KPI_CONFIG.api.hourlyBreakdown}?location=${encodeURIComponent(location)}&date=${selectedDate}`),
            fetchJson(`${KPI_CONFIG.api.monthlyDailyBreakdown}?location=${encodeURIComponent(location)}&yearMonth=${yearMonth}`)
        ]);

        // Yearly history is static (no date filter)
        let yearlyHistory = null;
        if (KPI_CONFIG.api.yearlyCostHistory) {
            try {
                yearlyHistory = await fetchJson(`${KPI_CONFIG.api.yearlyCostHistory}?location=${encodeURIComponent(location)}`);
            } catch (err) {
                console.warn('Yearly cost history fetch error:', err.message);
            }
        }

        // Read selected unit
        currentUnit = document.getElementById('kpi-unit').value || 'vnd';

        const isKwh = currentUnit === 'kwh';
        const unitLabel = isKwh ? 'kWh' : 'VND';

        // Update KPI cards
        document.getElementById('kpi-today-cost').textContent = isKwh
            ? (summary.todayKwh || 0).toLocaleString('vi-VN', { maximumFractionDigits: 1 })
            : formatNumber(summary.today || 0);
        document.getElementById('kpi-period-cost').textContent = isKwh
            ? (summary.totalKwh || 0).toLocaleString('vi-VN', { maximumFractionDigits: 1 })
            : formatNumber(summary.total || 0);

        const todayUnit = document.getElementById('kpi-today-unit');
        if (todayUnit) todayUnit.textContent = unitLabel;
        const periodUnit = document.getElementById('kpi-period-unit');
        if (periodUnit) periodUnit.textContent = unitLabel;

        document.getElementById('kpi-today-date').textContent = selectedDate;
        document.getElementById('kpi-period-month').textContent = yearMonth;

        // Update chart subtitles
        const hourlySub = document.getElementById('hourly-subtitle');
        if (hourlySub) hourlySub.textContent = `Date: ${selectedDate}`;
        const dailySub = document.getElementById('monthly-daily-subtitle');
        if (dailySub) dailySub.textContent = `Month: ${yearMonth}`;

        renderHourlyChart(hourlyBreakdown);
        renderMonthlyDailyChart(monthlyDailyBreakdown.breakdown || []);
        renderYearlyCostHistory(yearlyHistory);

    } catch (err) {
        console.error('Refresh data error:', err);
        alert('Error loading data. Please try again.');
    } finally {
        btn.innerHTML = originalHtml;
        btn.disabled = false;
    }
}

function setNoData(chartKey, container) {
    charts.destroy(chartKey);
    container.innerHTML = '<div class="no-data">No data available</div>';
}

function prepareCanvas(container, canvasId) {
    container.innerHTML = `<canvas id="${canvasId}"></canvas>`;
    return container.querySelector('canvas');
}

function createChartOptions({ yTitle, valueFormatter, xTitle = '', stacked = true }) {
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
    options.scales.y.ticks.callback = (value) => valueFormatter(value).replace(/\s?(VND|kWh|₫)$/u, '');
    options.plugins.legend.position = 'top';
    options.plugins.legend.align = 'start';
    options.plugins.legend.labels = {
        boxHeight: 10,
        boxWidth: 18,
        color: CHART_COLORS.text,
        font: { size: 12, weight: '600' },
        usePointStyle: true
    };
    options.plugins.tooltip.callbacks = {
        label: (context) => ` ${context.dataset.label}: ${valueFormatter(context.parsed.y)}`
    };

    return options;
}

function createBarDataset(label, data, color, stack = 'usage') {
    return {
        type: 'bar',
        label,
        data,
        backgroundColor: color,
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

// Render hourly cost breakdown chart (stacked bar + line)
function renderHourlyChart(data) {
    const container = document.getElementById('hourly-chart');

    if (!data || !data.current || data.current.length === 0) {
        setNoData('hourly-chart', container);
        return;
    }

    const isKwh = currentUnit === 'kwh';
    const valueKey = isKwh ? 'kwh' : 'cost';
    const yTitle = isKwh ? 'Energy (kWh)' : 'Cost (VND)';
    const formatter = isKwh
        ? (val) => val.toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' kWh'
        : (val) => formatNumber(val) + ' VND';

    // Organize data by hour
    const hours = Array.from({length: 24}, (_, i) => i);
    const offPeakData = Array(24).fill(0);
    const normalData = Array(24).fill(0);
    const rushHourData = Array(24).fill(0);
    const compareLineData = Array(24).fill(0);

    // Fill current day data (stacked bars)
    data.current.forEach(item => {
        const hour = item.hour;
        const value = item[valueKey] || 0;
        if (item.timeFrame.includes('Off')) {
            offPeakData[hour] += value;
        } else if (item.timeFrame.includes('Rush')) {
            rushHourData[hour] += value;
        } else {
            normalData[hour] += value;
        }
    });

    // Fill comparison line data
    if (data.compare && data.compare.length > 0) {
        data.compare.forEach(item => {
            const hour = item.hour;
            compareLineData[hour] += item[valueKey] || 0;
        });
    }

    prepareCanvas(container, 'hourly-chart-canvas');
    const config = {
        type: 'bar',
        data: {
            labels: hours.map(h => h.toString().padStart(2, '0') + ':00'),
            datasets: [
                createBarDataset('Off-peak', offPeakData, KPI_CONFIG.colors.offPeak),
                createBarDataset('Normal', normalData, KPI_CONFIG.colors.normal),
                createBarDataset('Rush Hour', rushHourData, KPI_CONFIG.colors.rushHour),
                createLineDataset('Yesterday', compareLineData, '#95a5a6')
            ]
        },
        options: createChartOptions({
            valueFormatter: formatter,
            xTitle: 'Hour of Day',
            yTitle
        })
    };

    charts.create('hourly-chart', 'hourly-chart-canvas', config);
}

// Render monthly daily cost breakdown chart (stacked bar + optional target line)
function renderMonthlyDailyChart(data) {
    const container = document.getElementById('monthly-daily-chart');

    if (!data || data.length === 0) {
        setNoData('monthly-daily-chart', container);
        return;
    }

    const isKwh = currentUnit === 'kwh';
    const valueKey = isKwh ? 'kwh' : 'cost';
    const yTitle = isKwh ? 'Energy (kWh)' : 'Cost (VND)';
    const formatter = isKwh
        ? (val) => val.toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' kWh'
        : (val) => formatNumber(val) + ' VND';

    // Get all unique dates
    const dates = [...new Set(data.map(d => d.date))].sort();
    
    // Initialize data arrays
    const offPeakData = Array(dates.length).fill(0);
    const normalData = Array(dates.length).fill(0);
    const rushHourData = Array(dates.length).fill(0);

    // Fill data
    data.forEach(item => {
        const dateIndex = dates.indexOf(item.date);
        if (dateIndex >= 0) {
            const value = item[valueKey] || 0;
            if (item.timeFrame.includes('Off')) {
                offPeakData[dateIndex] += value;
            } else if (item.timeFrame.includes('Rush')) {
                rushHourData[dateIndex] += value;
            } else {
                normalData[dateIndex] += value;
            }
        }
    });

    // Calculate average daily value for target line
    const dailyTotals = dates.map((_, i) => offPeakData[i] + normalData[i] + rushHourData[i]);
    const avgVal = dailyTotals.reduce((a, b) => a + b, 0) / dailyTotals.length;
    const targetLine = Array(dates.length).fill(avgVal);

    prepareCanvas(container, 'monthly-daily-chart-canvas');
    const config = {
        type: 'bar',
        data: {
            labels: dates.map(d => d.split('-')[2]),
            datasets: [
                createBarDataset('Off-peak', offPeakData, KPI_CONFIG.colors.offPeak),
                createBarDataset('Normal', normalData, KPI_CONFIG.colors.normal),
                createBarDataset('Rush Hour', rushHourData, KPI_CONFIG.colors.rushHour),
                createLineDataset('Average', targetLine, CHART_COLORS.average, { dashed: true })
            ]
        },
        options: createChartOptions({
            valueFormatter: formatter,
            xTitle: 'Day of Month',
            yTitle
        })
    };

    charts.create('monthly-daily-chart', 'monthly-daily-chart-canvas', config);
}

// Render Yearly Cost History (Grouped Bar: Last Year vs Current Year)
function renderYearlyCostHistory(response) {
    const container = document.getElementById('yearly-cost-history-chart');

    if (!container) return; // No placeholder in DOM

    const isKwh = currentUnit === 'kwh';
    const valueKey = isKwh ? 'kwh' : 'cost';
    const yTitle = isKwh ? 'Energy (kWh)' : 'Cost (VND)';
    const tooltipFormatter = isKwh
        ? (val) => val.toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' kWh'
        : (val) => formatCurrencyVND(val);
    // Normalize response shapes
    let lastYearArr = [];
    let currYearArr = [];
    let lastLabel = 'Last Year';
    let currLabel = 'Current Year';

    // If no response, optionally render mock data for local preview when enabled.
    if (!response) {
        if (window.KPI_MOCK_YEARLY) {
            // generate simple mock: last year slightly lower than current year
            const gen = (base) => Array.from({ length: 12 }, (_, i) => ({ month: i + 1, cost: Math.round(base * (0.6 + Math.random() * 0.8)), kwh: Math.round(base / 2000 * (0.6 + Math.random() * 0.8)) }));
            response = {
                lastYear: gen(6000000),
                currentYear: gen(8000000),
                lastYearLabel: (new Date().getFullYear() - 1).toString(),
                currentYearLabel: (new Date().getFullYear()).toString()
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

    // Helper to build month-indexed array length 12
    const buildMonthArray = (arr) => {
        const out = Array(12).fill(0);
        if (!Array.isArray(arr)) return out;
        arr.forEach(item => {
            const m = Number(item.month);
            const v = Number(item[valueKey]) || 0;
            if (m >= 1 && m <= 12) out[m - 1] = v;
        });
        return out;
    };

    const lastVals = buildMonthArray(lastYearArr);
    const currVals = buildMonthArray(currYearArr);

    const labels = Array.from({ length: 12 }, (_, i) => 'T' + (i + 1));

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
            stacked: false,
            valueFormatter: tooltipFormatter,
            xTitle: 'Month',
            yTitle
        })
    };

    charts.create('yearly-cost-history-chart', 'yearly-cost-history-chart-canvas', config);
}

// Initialize on page load
document.addEventListener('DOMContentLoaded', initKPIDashboard);
