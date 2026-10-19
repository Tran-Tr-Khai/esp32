import { createChartJsFactory } from '../../charts/chart-factory.js';
import {
    CHART_COLORS,
    CHART_EMPTY_STATE,
    chartLegendMarginPlugin,
    createCartesianChartOptions,
    withAlpha
} from '../../charts/chart-theme.js';
import { toLocalDateKey } from '../../core/date-formatters.js';
import { createElectricityApiClient } from './api-client.js';

const KPI_CONFIG = {
    colors: {
        rushHour: '#C0392B',
        normal: '#27AE60',
        offPeak: '#2980B9',
        currentYear: '#5b8fd1'
    }
};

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
        label: (context) =>
            ` ${context.dataset.label}: ${formatTooltipValue(unit, context.parsed.y)}`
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

function createShellMarkup({ showSummaryCards, hideLocationFilter = false }) {
    const locationControl = hideLocationFilter
        ? '<div class="kpi-location-chip" data-kpi-location-label></div>'
        : `
            <select id="kpi-location" class="form-control">
                <option value="">Loading...</option>
            </select>
        `;

    return `
        <div class="electricity-kpi-page electricity-kpi-page--embedded">
            <section class="electricity-panel kpi-filters">
                <div class="filter-grid"> 
                    <div class="filter-item">
                        ${locationControl}
                    </div>

                    <div class="filter-item">
                        <label class="filter-label">Date</label>
                        <input type="date" id="kpi-date" class="form-control">
                    </div>

                    <div class="filter-item">
                        <label class="filter-label">Unit</label>
                        <select id="kpi-unit" class="form-control">
                            <option value="kwh">kWh</option>
                            <option value="vnd">VND</option>
                        </select>
                    </div>

                    <div class="filter-item filter-button-group">
                        <button id="kpi-refresh" class="btn btn-primary" type="button">
                            Refresh Data
                        </button>
                    </div>
                </div>
            </section>
            ${
                showSummaryCards
                    ? `
            <section class="electricity-panel">
                <header class="electricity-panel__header">
                    <h2 class="electricity-panel__title">
                        <i class="fas fa-chart-line"></i>
                        KPI Summary
                    </h2>
                </header>
                <div class="kpi-cards-row">
                    <div class="kpi-card card">
                        <div class="kpi-card-header">
                            <span class="kpi-card-title">Day</span>
                        </div>
                        <div class="kpi-card-body">
                            <div class="kpi-value" id="kpi-today-cost">--</div>
                            <div class="kpi-label" id="kpi-today-unit">kWh</div>
                            <div class="kpi-period" id="kpi-today-date">--</div>
                        </div>
                    </div>
                    <div class="kpi-card card">
                        <div class="kpi-card-header">
                            <span class="kpi-card-title">Monthly</span>
                        </div>
                        <div class="kpi-card-body">
                            <div class="kpi-value" id="kpi-period-cost">--</div>
                            <div class="kpi-label" id="kpi-period-unit">kWh</div>
                            <div class="kpi-period" id="kpi-period-month">--</div>
                        </div>
                    </div>
                </div>
            </section>
            `
                    : ''
            }
            <div class="kpi-charts-row kpi-charts-row--two">
                <section class="electricity-panel">
                    <header class="electricity-panel__header">
                        <h2 class="electricity-panel__title">
                            <i class="fas fa-bolt"></i>
                            Time
                        </h2>
                        <div class="chart-subtitle" id="hourly-subtitle"></div>
                    </header>
                    <div class="kpi-chart-card card">
                        <div class="chart-body">
                            <div id="hourly-chart" class="chart-container"></div>
                        </div>
                    </div>
                </section>
                <section class="electricity-panel">
                    <header class="electricity-panel__header">
                        <h2 class="electricity-panel__title">
                            <i class="fas fa-calendar-day"></i>
                            Day
                        </h2>
                        <div class="chart-subtitle" id="monthly-daily-subtitle"></div>
                    </header>
                    <div class="kpi-chart-card card">
                        <div class="chart-body">
                            <div id="monthly-daily-chart" class="chart-container"></div>
                        </div>
                    </div>
                </section>
            </div>
            <section class="electricity-panel">
                <header class="electricity-panel__header">
                    <h2 class="electricity-panel__title">
                        <i class="fas fa-calendar-alt"></i>
                        Month
                    </h2>
                    <div class="chart-subtitle">Year comparison</div>
                </header>
                <div class="kpi-chart-card card">
                    <div class="chart-body">
                        <div id="yearly-cost-history-chart" class="chart-container"></div>
                    </div>
                </div>
            </section>
        </div>
    `;
}

export function createElectricityKpiDetailView({
    root = document,
    api = createElectricityApiClient(),
    charts = createChartJsFactory(),
    showSummaryCards = true,
    renderShell = false,
    initialLocation = '',
    hideLocationFilter = false,
    fixedLocation = ''
} = {}) {
    const scope = root === document ? document : root;
    let started = false;
    let destroyed = false;
    let startPromise = null;
    let refreshToken = 0;
    const eventBindings = [];

    function getEl(id) {
        if (scope === document) {
            return document.getElementById(id);
        }
        return scope.querySelector(`#${id}`);
    }

    function setNoData(chartKey, container) {
        charts.destroy(chartKey);
        if (container) {
            const emptyState = document.createElement('div');
            emptyState.className = 'no-data';
            emptyState.textContent = CHART_EMPTY_STATE.message;
            container.replaceChildren(emptyState);
        }
    }

    function prepareCanvas(container, canvasId) {
        if (!container) {
            return null;
        }

        const canvas = document.createElement('canvas');
        canvas.id = canvasId;
        container.replaceChildren(canvas);
        return canvas;
    }

    function getSelectedUnit() {
        return getEl('kpi-unit')?.value || 'kwh';
    }

    function getChartValueKey(unit = state.currentUnit) {
        return unit === 'kwh' ? 'kwh' : 'cost';
    }

    function updateSummaryValues(summary, selectedDate, yearMonth, unit) {
        if (!showSummaryCards) {
            return;
        }

        const isKwh = unit === 'kwh';
        const unitLabel = isKwh ? 'kWh' : 'VND';
        const todayCost = getEl('kpi-today-cost');
        const periodCost = getEl('kpi-period-cost');
        const todayUnit = getEl('kpi-today-unit');
        const periodUnit = getEl('kpi-period-unit');
        const todayDate = getEl('kpi-today-date');
        const periodMonth = getEl('kpi-period-month');

        if (todayCost)
            todayCost.textContent = formatAxisValue(unit, isKwh ? summary.todayKwh : summary.today);
        if (periodCost)
            periodCost.textContent = formatAxisValue(
                unit,
                isKwh ? summary.totalKwh : summary.total
            );
        if (todayUnit) todayUnit.textContent = unitLabel;
        if (periodUnit) periodUnit.textContent = unitLabel;
        if (todayDate) todayDate.textContent = selectedDate;
        if (periodMonth) periodMonth.textContent = yearMonth;
    }

    function renderHourlyChart(data, valueKey) {
        const container = getEl('hourly-chart');
        if (!container) return;

        if (!data || !data.current || data.current.length === 0) {
            setNoData('hourly-chart', container);
            return;
        }

        const unit = state.currentUnit;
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
        charts.create('hourly-chart', 'hourly-chart-canvas', {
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
        });
    }

    function renderMonthlyDailyChart(data, valueKey) {
        const container = getEl('monthly-daily-chart');
        if (!container) return;

        if (!data || data.length === 0) {
            setNoData('monthly-daily-chart', container);
            return;
        }

        const unit = state.currentUnit;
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

        const dailyTotals = dates.map(
            (_, index) => offPeakData[index] + normalData[index] + rushHourData[index]
        );
        const avgVal = dailyTotals.reduce((sum, value) => sum + value, 0) / dailyTotals.length;
        const targetLine = Array(dates.length).fill(avgVal);

        prepareCanvas(container, 'monthly-daily-chart-canvas');
        charts.create('monthly-daily-chart', 'monthly-daily-chart-canvas', {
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
        });
    }

    function renderYearlyCostHistory(response, valueKey) {
        const container = getEl('yearly-cost-history-chart');
        if (!container) return;

        const unit = state.currentUnit;
        const yTitle = unit === 'kwh' ? 'Energy (kWh)' : 'Cost (VND)';

        let lastYearArr = [];
        let currYearArr = [];
        let lastLabel = 'Last Year';
        let currLabel = 'Current Year';

        if (!response) {
            setNoData('yearly-cost-history-chart', container);
            return;
        }

        if (Array.isArray(response)) {
            currYearArr = response;
        } else {
            lastYearArr =
                response.lastYear || response.previousYear || response.last || response.prev || [];
            currYearArr =
                response.currentYear ||
                response.thisYear ||
                response.current ||
                response.curr ||
                [];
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
        charts.create('yearly-cost-history-chart', 'yearly-cost-history-chart-canvas', {
            type: 'bar',
            data: {
                labels,
                datasets: [
                    createBarDataset(lastLabel, lastVals, '#afb4bbff', lastLabel),
                    createBarDataset(currLabel, currVals, KPI_CONFIG.colors.currentYear, currLabel)
                ]
            },
            options: createChartOptions({
                unit,
                stacked: false,
                xTitle: 'Month',
                yTitle
            }),
            plugins: [chartLegendMarginPlugin]
        });
    }

    async function setupLocationOptions() {
        const locSelect = getEl('kpi-location');
        if (!locSelect) return;

        const locResp = await api.meters.locations();
        if (Array.isArray(locResp.locations)) {
            locSelect.replaceChildren(
                ...locResp.locations.map((location) => {
                    const option = document.createElement('option');
                    option.value = location;
                    option.textContent = location;
                    return option;
                })
            );

            const urlLoc = new URLSearchParams(window.location.search).get('location');
            const defaultLoc = initialLocation || urlLoc || 'Workshop 2';
            const hasDefault = Array.from(locSelect.options).some(
                (option) => option.value === defaultLoc
            );

            if (hasDefault) {
                locSelect.value = defaultLoc;
            } else if (locSelect.options.length > 0) {
                locSelect.selectedIndex = 0;
            }
        }
    }

    async function refreshData() {
        if (destroyed) return;

        const requestToken = ++refreshToken;
        const location = fixedLocation || getEl('kpi-location')?.value;
        const selectedDate = getEl('kpi-date')?.value || toLocalDateKey();
        const yearMonth = selectedDate.slice(0, 7);

        if (!location) {
            alert('Please select location');
            return;
        }

        state.currentUnit = getSelectedUnit();
        const button = getEl('kpi-refresh');
        const originalHtml = button?.innerHTML || '';
        if (button) {
            button.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Loading...';
            button.disabled = true;
        }

        try {
            const [summary, hourlyBreakdown, monthlyDailyBreakdown] = await Promise.all([
                api.kpis.costSummary({ location, date: selectedDate }),
                api.kpis.hourlyBreakdown({ location, date: selectedDate }),
                api.kpis.monthlyBreakdown({ location, yearMonth })
            ]);
            if (destroyed || requestToken !== refreshToken) return;

            let yearlyHistory = null;
            try {
                yearlyHistory = await api.kpis.yearlyCost({
                    location,
                    year: Number(yearMonth.slice(0, 4))
                });
            } catch (error) {
                console.warn('Yearly cost history fetch error:', error.message);
            }
            if (destroyed || requestToken !== refreshToken) return;

            state.currentUnit = getSelectedUnit();
            updateSummaryValues(summary, selectedDate, yearMonth, state.currentUnit);
            getEl('hourly-subtitle') &&
                (getEl('hourly-subtitle').textContent = `Date: ${selectedDate}`);
            getEl('monthly-daily-subtitle') &&
                (getEl('monthly-daily-subtitle').textContent = `Month: ${yearMonth}`);

            const valueKey = getChartValueKey();
            renderHourlyChart(hourlyBreakdown, valueKey);
            renderMonthlyDailyChart(monthlyDailyBreakdown.breakdown || [], valueKey);
            renderYearlyCostHistory(yearlyHistory, valueKey);
        } catch (error) {
            if (destroyed || requestToken !== refreshToken) return;
            console.error('Refresh data error:', error);
            alert('Error loading data. Please try again.');
        } finally {
            if (button && !destroyed && requestToken === refreshToken) {
                button.innerHTML = originalHtml;
                button.disabled = false;
            }
        }
    }

    function bind(target, eventName, handler) {
        if (!target) return;
        target.addEventListener(eventName, handler);
        eventBindings.push(() => target.removeEventListener(eventName, handler));
    }

    function bindEvents() {
        if (eventBindings.length > 0) return;
        bind(getEl('kpi-refresh'), 'click', refreshData);
        bind(getEl('kpi-location'), 'change', refreshData);
        bind(getEl('kpi-unit'), 'change', refreshData);
    }

    function renderShellIfNeeded() {
        if (!renderShell) {
            return;
        }

        root.innerHTML = createShellMarkup({
            showSummaryCards,
            hideLocationFilter
        });
        root.querySelector('[data-kpi-location-label]')?.append(
            document.createTextNode(fixedLocation || initialLocation || '--')
        );
    }

    async function start() {
        if (destroyed) return api;
        if (startPromise) return startPromise;
        if (started) return api;

        started = true;
        state.currentUnit = getSelectedUnit();
        startPromise = (async () => {
            renderShellIfNeeded();
            if (!hideLocationFilter) {
                await setupLocationOptions();
            }
            if (destroyed) return api;

            const unitSelect = getEl('kpi-unit');
            if (unitSelect && unitSelect.value !== 'kwh') {
                unitSelect.value = 'kwh';
            }
            state.currentUnit = getSelectedUnit();

            const dateInput = getEl('kpi-date');
            if (dateInput) {
                const today = toLocalDateKey();
                if (!dateInput.value) {
                    dateInput.value = today;
                }
                dateInput.max = today;
            }

            bindEvents();
            await refreshData();
            return api;
        })().finally(() => {
            startPromise = null;
        });

        return startPromise;
    }

    function destroy() {
        if (destroyed) return;

        destroyed = true;
        refreshToken += 1;
        eventBindings.splice(0).forEach((unbind) => unbind());
        charts.destroyAll();
    }

    function resize() {
        charts.resizeAll();
    }

    const state = {
        currentUnit: 'kwh'
    };

    return {
        start,
        refreshData,
        destroy,
        resize
    };
}
