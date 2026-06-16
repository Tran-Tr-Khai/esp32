import { createChartJsFactory } from '../../charts/chart-factory.js';
import { createCartesianChartOptions, chartLegendMarginPlugin } from '../../charts/chart-theme.js';
import { createApiClient } from '../../core/api-client.js';
import {
    getCurrentYearMonthParts,
    populateMonthSelect,
    populateYearSelect
} from '../electricity/electricity-period-controls.js';
import { WATER_REPORT } from './config.js';

if (typeof document !== 'undefined') {
(function () {
    'use strict';

    // ── Config ──────────────────────────────────────────────────────────────
    const API = WATER_REPORT.api;
    const COLORS = WATER_REPORT.colors;
    const VSIP_LOCATION = WATER_REPORT.vsipLocation;
    const YEAR_OFFSETS = WATER_REPORT.yearOffsets;
    const MONTH_NAMES = WATER_REPORT.monthNames;
    const isPopupWater = Boolean(document.querySelector('.popup-water'));
    const POPUP_LOCATION_ORDER = Object.freeze([
        VSIP_LOCATION,
        'Boiler',
        'General',
        'Workshop 2',
        'Workshop 3'
    ]);
    const POPUP_LOCATION_COLORS = Object.freeze({
        [VSIP_LOCATION]: '#4f90c9',
        Boiler: '#4d9989',
        General: '#e69f44',
        'Workshop 2': '#a35f8f',
        'Workshop 3': '#80d35a'
    });

    // ── State ────────────────────────────────────────────────────────────────
    const state = {
        month: new Date().getMonth() + 1,
        year:  new Date().getFullYear(),
        locations: ['all'],
        viewMode: 'daily',
        colorMap: {}
    };
    const api = createApiClient();
    const charts = createChartJsFactory();

    // ── Bootstrap ────────────────────────────────────────────────────────────
    document.addEventListener('DOMContentLoaded', async () => {
        if (document.querySelector('.popup-water')) {
            await loadPopupCharts();
            return;
        }

        initFilters();
        bindEvents();
        await Promise.all([loadCards(), loadLocationFilter()]);
        await loadChart();
    });

    // ── Filter Initialization ──────────────────────────────────────────────
    function initFilters() {
        const monthEl = document.getElementById('filter-month');
        const yearEl = document.getElementById('filter-year');
        const current = getCurrentYearMonthParts();

        populateMonthSelect(monthEl, String(state.month).padStart(2, '0'), {
            monthLabels: MONTH_NAMES
        });
        populateYearSelect(yearEl, state.year || current.year, {
            startYear: current.year - 5,
            endYear: current.year + 1
        });

        if (monthEl) monthEl.value = String(state.month).padStart(2, '0');
        if (yearEl) yearEl.value = String(state.year);
    }

    // ── Event Binding ─────────────────────────────────────────────────────
    function bindEvents() {
        el('refresh-all-cards')?.addEventListener('click', loadCards);

        el('filter-month')?.addEventListener('change', async () => {
            state.month = parseInt(el('filter-month').value, 10);
            await Promise.all([loadCards(), loadChart()]);
        });

        el('filter-year')?.addEventListener('change', async () => {
            state.year = parseInt(el('filter-year').value, 10);
            await Promise.all([loadCards(), loadChart()]);
        });

        el('filter-location')?.addEventListener('change', async (e) => {
            const v = e.target.value;
            state.locations = (v === 'all' || !v) ? ['all'] : [v];
            await loadChart();
        });

        el('btn-daily-view')?.addEventListener('click',   () => setViewMode('daily'));
        el('btn-monthly-view')?.addEventListener('click', () => setViewMode('monthly'));
    }

    function setViewMode(mode) {
        state.viewMode = mode;
        el('btn-daily-view')?.classList.toggle('active', mode === 'daily');
        el('btn-monthly-view')?.classList.toggle('active', mode === 'monthly');
        const titleEl = el('chart-title');
        if (titleEl) titleEl.textContent = mode === 'daily' ? 'Daily water usage' : 'Monthly water usage';
        loadChart();
    }

    // ── Cards ────────────────────────────────────────────────────────────────
    async function loadCards() {
        const grid = el('kpi-cards-grid');
        if (!grid) return;
        showSpinner(grid);

        try {
            const [summaryData, yearlyData] = await Promise.all([
                api.get(`${API.locationsSummary}?month=${state.month}&year=${state.year}`),
                api.get(`${API.yearlySummary}?year=${state.year}`)
            ]);

            // Build yearly consumption map: DB value + manual invoice offset for new meters
            const yearlyMap = {};
            (yearlyData.locations || []).forEach(r => {
                yearlyMap[r.location] = Number(r.consume_m3 ?? 0) + (YEAR_OFFSETS[r.location] || 0);
            });
            // Apply offset for locations not yet present in yearly DB (meter installed mid-year)
            Object.entries(YEAR_OFFSETS).forEach(([loc, offset]) => {
                if (yearlyMap[loc] === undefined) yearlyMap[loc] = offset;
            });

            const rows = summaryData.locations || [];
            rows.forEach((row, i) => {
                if (!state.colorMap[row.location]) {
                    state.colorMap[row.location] = COLORS[i % COLORS.length];
                }
            });

            // VSIP card always first
            const sorted = [
                ...rows.filter(r => r.location === VSIP_LOCATION),
                ...rows.filter(r => r.location !== VSIP_LOCATION)
            ];

            renderCards(grid, sorted, yearlyMap);

            const periodLabel = `${MONTH_NAMES[state.month - 1]} ${state.year}`;
            const periodEl = el('kpi-period');
            if (periodEl) periodEl.textContent = periodLabel;
        } catch (err) {
            console.error('[Report] loadCards error', err);
            showError(grid);
        }
    }

    function renderCards(container, rows, yearlyMap = {}) {
        if (!rows.length) {
            container.innerHTML = '<div class="no-data">No data available</div>';
            return;
        }

        const fragment = document.createDocumentFragment();

        rows.forEach(row => {
            const isSource  = row.location === VSIP_LOCATION;
            const color     = state.colorMap[row.location] || COLORS[0];
            const name      = isSource ? 'VSIP' : escapeHtml(row.location);
            const consumeM3 = Number(row.consume_m3 ?? 0);
            const yearM3    = yearlyMap[row.location] ?? 0;

            const card = document.createElement('div');
            card.className = `location-card${isSource ? ' location-card--source' : ''}`;
            card.style.borderLeftColor = color;

            card.innerHTML = `
                <div class="location-card-header">
                    <i class="fas fa-${isSource ? 'water' : 'tint'} location-icon" style="color:${color}"></i>
                    <span class="location-name" style="color:${color}">${name}</span>
                </div>
                <div class="location-card-body">
                    <div class="metric-row">
                        <span class="metric-label">Month</span>
                        <span class="metric-value" style="color:${color}">${formatNum(consumeM3)}<span class="metric-unit"> m\u00b3</span></span>
                    </div>
                    <div class="metric-row metric-row--secondary">
                        <span class="metric-label">Year</span>
                        <span class="metric-value metric-value--secondary">${formatNum(yearM3)}<span class="metric-unit"> m\u00b3</span></span>
                    </div>
                </div>
            `;
            fragment.appendChild(card);
        });

        container.innerHTML = '';
        container.appendChild(fragment);
    }

    // ── Location Filter ───────────────────────────────────────────────────
    async function loadLocationFilter() {
        try {
            const data = await api.get(API.locations);
            const locs = data.locations || [];
            const sel  = el('filter-location');
            if (!sel) return;

            const frag = document.createDocumentFragment();
            const all  = document.createElement('option');
            all.value = 'all'; all.textContent = 'All Locations';
            frag.appendChild(all);

            // VSIP (Total) first, then the rest
            const sorted = [
                ...locs.filter(l => l === VSIP_LOCATION),
                ...locs.filter(l => l !== VSIP_LOCATION)
            ];

            sorted.forEach(loc => {
                const opt = document.createElement('option');
                opt.value = loc;
                opt.textContent = loc === VSIP_LOCATION ? 'VSIP' : loc;
                frag.appendChild(opt);
            });

            sel.innerHTML = '';
            sel.appendChild(frag);
        } catch (err) {
            console.error('[Report] loadLocationFilter error', err);
        }
    }

    // ── Chart ────────────────────────────────────────────────────────────────
    async function loadChart() {
        const chartDiv = el('volume-chart');
        if (!chartDiv) return;

        try {
            const locParam = state.locations.includes('all') ? 'all' : state.locations.join(',');

            if (state.viewMode === 'daily') {
                const data = (await api.get(`${API.dailyVolume}?month=${state.month}&year=${state.year}&locations=${locParam}`)).data || [];
                renderDailyChart(chartDiv, data);
            } else {
                const data = (await api.get(`${API.monthlyVolume}?year=${state.year}&locations=${locParam}`)).data || [];
                renderMonthlyChart(chartDiv, data);
            }
        } catch (err) {
            console.error('[Report] loadChart error', err);
            showError(chartDiv);
        }
    }

    async function loadPopupCharts() {
        const dayChart = el('volume-chart-day');
        const monthChart = el('volume-chart-month');
        if (!dayChart || !monthChart) return;

        try {
            const [summaryData, dailyData, monthlyData] = await Promise.all([
                api.get(`${API.locationsSummary}?month=${state.month}&year=${state.year}`),
                api.get(`${API.dailyVolume}?month=${state.month}&year=${state.year}&locations=all`),
                api.get(`${API.monthlyVolume}?year=${state.year}&locations=all`)
            ]);

            const rows = summaryData.locations || [];
            const orderedRows = sortLocationsForPopup(rows);

            orderedRows.forEach((row) => {
                const color = POPUP_LOCATION_COLORS[row.location];
                if (color) {
                    state.colorMap[row.location] = color;
                }
            });

            renderPopupSharedLegend(orderedRows);

            renderDailyChart(dayChart, dailyData.data || [], 'popup-water-day-chart-canvas');
            renderMonthlyChart(monthChart, monthlyData.data || [], 'popup-water-month-chart-canvas');
        } catch (err) {
            console.error('[Report] loadPopupCharts error', err);
            showError(dayChart);
            showError(monthChart);
        }
    }

    function buildChartConfig(categories, series, xTitle) {
        const options = createCartesianChartOptions({
            showLegend: !isPopupWater,
            yTitle: 'Volume (m\u00b3)'
        });

        if (isPopupWater) {
            options.plugins.legend.display = false;
        }

        options.scales.x.title = {
            display: true,
            text: xTitle
        };
        options.scales.y.ticks.callback = (value) => formatNum(value);
        options.plugins.tooltip.callbacks = {
            label: (context) => ` ${context.dataset.label}: ${formatNum(context.parsed.y)} m\u00b3`
        };

        return {
            type: 'bar',
            data: {
                labels: categories,
                datasets: series.map((item) => {
                    const key = item.name === 'VSIP' ? VSIP_LOCATION : item.name;
                    const color = state.colorMap[key] || COLORS[0];

                    return {
                        label: item.name,
                        data: item.data,
                        backgroundColor: color,
                        borderColor: color,
                        borderRadius: 4,
                        borderSkipped: false,
                        borderWidth: 0,
                        maxBarThickness: 42
                    };
                })
            },
            options,
            plugins: [chartLegendMarginPlugin]
        };
    }

    function renderDailyChart(chartDiv, data, chartCanvasId = 'volume-chart-canvas') {
        if (!data.length) { showNoData(chartDiv); return; }

        const locMap = {};
        const datesSet = new Set();
        data.forEach(row => {
            locMap[row.location] = locMap[row.location] || {};
            locMap[row.location][row.date] = Number(row.consume_m3 ?? 0);
            datesSet.add(row.date);
        });

        const allDates = Array.from(datesSet).sort();
        // VSIP series first, then others
        const locKeys = [
            ...Object.keys(locMap).filter(k => k === VSIP_LOCATION),
            ...Object.keys(locMap).filter(k => k !== VSIP_LOCATION)
        ];
        if (isPopupWater) {
            locKeys.sort((a, b) => getPopupLocationRank(a) - getPopupLocationRank(b));
        }
        const series = locKeys.map(loc => ({
            name: loc === VSIP_LOCATION ? 'VSIP' : loc,
            data: allDates.map(d => locMap[loc][d] ?? 0)
        }));

        const cats = allDates.map(d => {
            // Handle both 'YYYY-MM-DD' and ISO 'YYYY-MM-DDTHH:...' from SQL
            const ymd = d.substring(0, 10).split('-').map(Number);
            const dt  = new Date(ymd[0], ymd[1] - 1, ymd[2]);
            return `${dt.toLocaleString('en-US', { month: 'short' })} ${String(dt.getDate()).padStart(2, '0')}`;
        });

        applyChart(chartDiv, buildChartConfig(cats, series, 'Date'), chartCanvasId);
    }

    function renderMonthlyChart(chartDiv, data, chartCanvasId = 'volume-chart-canvas') {
        if (!data.length) { showNoData(chartDiv); return; }

        const locMap = {};
        const monthsSet = new Set();
        data.forEach(row => {
            const key = `${row.year}-${String(row.month).padStart(2, '0')}`;
            locMap[row.location] = locMap[row.location] || {};
            locMap[row.location][key] = Number(row.consume_m3 ?? 0);
            monthsSet.add(key);
        });

        const allMonths = Array.from(monthsSet).sort();
        // VSIP series first, then others
        const locKeys = [
            ...Object.keys(locMap).filter(k => k === VSIP_LOCATION),
            ...Object.keys(locMap).filter(k => k !== VSIP_LOCATION)
        ];
        if (isPopupWater) {
            locKeys.sort((a, b) => getPopupLocationRank(a) - getPopupLocationRank(b));
        }
        const series = locKeys.map(loc => ({
            name: loc === VSIP_LOCATION ? 'VSIP' : loc,
            data: allMonths.map(m => locMap[loc][m] ?? 0)
        }));

        const cats = allMonths.map(m => {
            const [y, mo] = m.split('-');
            return `${MONTH_NAMES[parseInt(mo) - 1].slice(0, 3)} ${y}`;
        });

        applyChart(chartDiv, buildChartConfig(cats, series, 'Month'), chartCanvasId);
    }

    function applyChart(chartDiv, config, chartCanvasId = 'volume-chart-canvas') {
        chartDiv.innerHTML = `<canvas id="${chartCanvasId}"></canvas>`;
        charts.create(chartDiv.id, chartCanvasId, config);
    }

    function renderPopupSharedLegend(rows = []) {
        if (!isPopupWater) return;

        const legend = el('popup-water-shared-legend');
        if (!legend) return;

        const orderedRows = sortLocationsForPopup(rows);
        const fragment = document.createDocumentFragment();
        orderedRows.forEach((row) => {
            const color = state.colorMap[row.location] || COLORS[0];
            const item = document.createElement('div');
            item.className = 'popup-water-shared-legend-item';
            item.innerHTML = `
                <span class="popup-water-shared-legend-swatch" style="background:${color}"></span>
                <span>${escapeHtml(row.location === VSIP_LOCATION ? 'VSIP' : row.location)}</span>
            `;
            fragment.appendChild(item);
        });

        legend.innerHTML = '';
        legend.appendChild(fragment);
    }

    function sortLocationsForPopup(rows = []) {
        if (!isPopupWater) {
            return rows;
        }

        return [...rows].sort((a, b) => getPopupLocationRank(a.location) - getPopupLocationRank(b.location));
    }

    function getPopupLocationRank(location) {
        const index = POPUP_LOCATION_ORDER.indexOf(location);
        return index === -1 ? POPUP_LOCATION_ORDER.length + 1 : index;
    }

    // ── Utilities ────────────────────────────────────────────────────────────
    function el(id) { return document.getElementById(id); }

    function formatNum(v, dec = 2) {
        if (v === null || v === undefined || isNaN(v)) return '0';
        return Number(v).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
    }

    function escapeHtml(text) {
        const d = document.createElement('div');
        d.textContent = String(text);
        return d.innerHTML;
    }

    function showSpinner(container) {
        container.innerHTML = '<div class="loading-spinner"><i class="fas fa-spinner fa-spin fa-2x"></i><p>Loading\u2026</p></div>';
    }

    function showNoData(container) {
        container.innerHTML = '<div class="no-data">No data available for selected period</div>';
    }

    function showError(container) {
        container.innerHTML = '<div class="error-message">Failed to load data</div>';
    }
})();
}
