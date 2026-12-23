import { bindFilters, pushFilters } from '../../core/url-state.js';
import { createChartJsFactory } from '../../charts/chart-factory.js';
import { createCartesianChartOptions, chartLegendMarginPlugin } from '../../charts/chart-theme.js';
import { createApiClient } from '../../core/api-client.js';
import { withQuery } from '../../core/query-params.js';
import { renderEmptyState } from '../../core/empty-state.js';
import {
    getCurrentYearMonthParts,
    populateMonthSelect,
    populateYearSelect
} from '../electricity/period-controls.js';
import { WATER_API, WATER_REPORT } from './config.js';
import { dailyCategories, monthlyCategories } from './chart-periods.js';

const t = (value) => window.AppI18n?.t?.(value) || value;

if (typeof document !== 'undefined') {
    (function () {
        'use strict';

        // ── Config ──────────────────────────────────────────────────────────────
        const API = {
            ...WATER_REPORT.api,
            locations: WATER_API.operational.locations
        };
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
        const LOCATION_COLORS = Object.freeze({
            total: '#4f90c9',
            boiler: '#4d9989',
            general: '#e69f44',
            'workshop 2': '#a35f8f',
            'workshop 3': '#80d35a'
        });

        // ── State ────────────────────────────────────────────────────────────────
        const state = {
            month: new Date().getMonth() + 1,
            year: new Date().getFullYear(),
            locations: ['all'],
            viewMode: 'daily',
            colorMap: {}
        };
        const api = createApiClient();
        const charts = createChartJsFactory();
        let cardsRequestId = 0;
        let chartRequestId = 0;

        // ── Bootstrap ────────────────────────────────────────────────────────────
        document.addEventListener('DOMContentLoaded', async () => {
            if (document.querySelector('.popup-water')) {
                await loadPopupCharts();
                return;
            }

            initFilters();
            const month = el('filter-month');
            const year = el('filter-year');
            const defaults = { month: month.value, year: year.value };
            await loadLocationFilter();
            bindEvents();
            bindFilters((url) => {
                state.month = Number(url.select('month', month, defaults.month));
                state.year = Number(url.select('year', year, defaults.year));
                state.locations = [url.select('location', el('filter-location'), 'all') || 'all'];
                state.viewMode = url.choice('view', ['daily', 'monthly'], 'daily');
                syncView();
                void loadReportData();
            });
            window.addEventListener('app-language-change', async () => {
                await Promise.all([loadCards(), loadLocationFilter()]);
                await loadChart();
            });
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
        function saveFilters() {
            pushFilters({
                year: state.year, month: state.month, view: state.viewMode, location: state.locations[0]
            });
        }

        function bindEvents() {
            el('filter-month')?.addEventListener('change', async () => {
                state.month = parseInt(el('filter-month').value, 10);
                saveFilters();
                await loadReportData();
            });

            el('filter-year')?.addEventListener('change', async () => {
                state.year = parseInt(el('filter-year').value, 10);
                saveFilters();
                await loadReportData();
            });

            el('filter-location')?.addEventListener('change', async (e) => {
                const v = e.target.value;
                state.locations = v === 'all' || !v ? ['all'] : [v];
                saveFilters();
                await loadChart();
            });

            el('btn-daily-view')?.addEventListener('click', () => setViewMode('daily'));
            el('btn-monthly-view')?.addEventListener('click', () => setViewMode('monthly'));
        }

        function setViewMode(mode) {
            state.viewMode = mode;
            syncView();
            saveFilters();
            void loadChart();
        }

        function syncView() {
            const mode = state.viewMode;
            el('btn-daily-view')?.classList.toggle('active', mode === 'daily');
            el('btn-monthly-view')?.classList.toggle('active', mode === 'monthly');
            const titleEl = el('chart-title');
            if (titleEl)
                titleEl.textContent =
                    mode === 'daily' ? t('Daily water usage') : t('Monthly water usage');
        }

        // ── Cards ────────────────────────────────────────────────────────────────
        async function loadCards() {
            const grid = el('kpi-cards-grid');
            if (!grid) return;
            const requestId = ++cardsRequestId;
            showSpinner(grid);

            try {
                const [summaryData, yearlyData] = await Promise.all([
                    api.get(
                        buildUrl(API.locationsSummary, { month: state.month, year: state.year })
                    ),
                    api.get(buildUrl(API.yearlySummary, { year: state.year }))
                ]);
                if (requestId !== cardsRequestId) return;

                // Build yearly consumption map: DB value + manual invoice offset for new meters
                const yearlyMap = {};
                (yearlyData.locations || []).forEach((r) => {
                    yearlyMap[r.location] =
                        Number(r.consume_m3 ?? 0) + (YEAR_OFFSETS[r.location] || 0);
                });
                // Apply offset for locations not yet present in yearly DB (meter installed mid-year)
                Object.entries(YEAR_OFFSETS).forEach(([loc, offset]) => {
                    if (yearlyMap[loc] === undefined) yearlyMap[loc] = offset;
                });

                const rows = summaryData.locations || [];
                rows.forEach((row, i) => {
                    const key = normalizeLocationKey(row.location);
                    if (!state.colorMap[key]) {
                        state.colorMap[key] = LOCATION_COLORS[key] || COLORS[i % COLORS.length];
                    }
                });

                // VSIP card always first
                const sorted = [
                    ...rows.filter((r) => r.location === VSIP_LOCATION),
                    ...rows.filter((r) => r.location !== VSIP_LOCATION)
                ];

                renderCards(grid, sorted, yearlyMap);
            } catch (err) {
                if (requestId !== cardsRequestId) return;
                console.error('[Report] loadCards error', err);
                showError(grid);
            }
        }

        function renderCards(container, rows, yearlyMap = {}) {
            if (!rows.length) {
                renderEmptyState(container, t('No data available'), {
                    variant: 'panel',
                    className: 'no-data'
                });
                return;
            }

            const fragment = document.createDocumentFragment();

            rows.forEach((row, index) => {
                const isSource = row.location === VSIP_LOCATION;
                const color = getLocationColor(row.location, index);
                const name = isSource ? 'VSIP' : escapeHtml(row.location);
                const consumeM3 = Number(row.consume_m3 ?? 0);
                const yearM3 = yearlyMap[row.location] ?? 0;

                const card = document.createElement('div');
                card.className = 'location-card app-dashboard-card';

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
                const sel = el('filter-location');
                if (!sel) return;

                const frag = document.createDocumentFragment();
                const all = document.createElement('option');
                all.value = 'all';
                all.textContent = t('All Locations');
                frag.appendChild(all);

                // VSIP (Total) first, then the rest
                const sorted = [
                    ...locs.filter((l) => l === VSIP_LOCATION),
                    ...locs.filter((l) => l !== VSIP_LOCATION)
                ];

                sorted.forEach((loc) => {
                    const opt = document.createElement('option');
                    opt.value = loc;
                    opt.textContent = loc === VSIP_LOCATION ? 'VSIP' : loc;
                    frag.appendChild(opt);
                });

                sel.innerHTML = '';
                sel.appendChild(frag);
                sel.value = state.locations[0];
            } catch (err) {
                console.error('[Report] loadLocationFilter error', err);
            }
        }

        // ── Chart ────────────────────────────────────────────────────────────────
        async function loadChart() {
            const chartDiv = el('volume-chart');
            if (!chartDiv) return;
            const requestId = ++chartRequestId;

            try {
                const locations = selectedLocationsParam();
                const endpoint = state.viewMode === 'daily' ? API.dailyVolume : API.monthlyVolume;
                const params =
                    state.viewMode === 'daily'
                        ? { month: state.month, year: state.year, locations }
                        : { year: state.year, locations };
                const data = (await api.get(buildUrl(endpoint, params))).data || [];
                if (requestId !== chartRequestId) return;

                if (data.length === 0) {
                    chartDiv.classList.add('is-empty');
                    renderEmptyState(chartDiv, t('No data available'), { variant: 'chart' });
                    return;
                }

                if (state.viewMode === 'daily') {
                    renderDailyChart(chartDiv, data);
                } else {
                    renderMonthlyChart(chartDiv, data);
                }
            } catch (err) {
                if (requestId !== chartRequestId) return;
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
                    api.get(
                        buildUrl(API.locationsSummary, { month: state.month, year: state.year })
                    ),
                    api.get(
                        buildUrl(API.dailyVolume, {
                            month: state.month,
                            year: state.year,
                            locations: 'all'
                        })
                    ),
                    api.get(buildUrl(API.monthlyVolume, { year: state.year, locations: 'all' }))
                ]);

                const rows = summaryData.locations || [];
                const orderedRows = sortLocationsForPopup(rows);

                orderedRows.forEach((row, index) => {
                    const color = getLocationColor(row.location, index);
                    if (color) {
                        state.colorMap[normalizeLocationKey(row.location)] = color;
                    }
                });

                renderPopupSharedLegend(orderedRows);

                renderDailyChart(dayChart, dailyData.data || [], 'popup-water-day-chart-canvas');
                renderMonthlyChart(
                    monthChart,
                    monthlyData.data || [],
                    'popup-water-month-chart-canvas'
                );
            } catch (err) {
                console.error('[Report] loadPopupCharts error', err);
                showError(dayChart);
                showError(monthChart);
            }
        }

        function buildChartConfig(categories, series, xTitle) {
            const options = createCartesianChartOptions({
                showLegend: !isPopupWater,
                yTitle: t('Volume (m³)')
            });

            if (isPopupWater) {
                options.plugins.legend.display = false;
            }

            options.scales.x.title = {
                display: true,
                text: xTitle
            };
            if (!isPopupWater) options.scales.x.ticks.autoSkip = false;
            options.scales.y.ticks.callback = (value) => formatNum(value);
            options.plugins.tooltip.callbacks = {
                label: (context) =>
                    ` ${t(context.dataset.label)}: ${formatNum(context.parsed.y)} m\u00b3`
            };

            return {
                type: 'bar',
                data: {
                    labels: categories,
                    datasets: series.map((item, index) => {
                        const key = item.name === 'VSIP' ? VSIP_LOCATION : item.name;
                        const color = getLocationColor(key, index);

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
            const { categories, series } = buildSeries(
                data,
                (row) => String(row.date).slice(0, 10),
                dailyCategories(state.year, state.month)
            );
            const cats = categories.map((category) => category.slice(-2));

            applyChart(chartDiv, buildChartConfig(cats, series, t('Date')), chartCanvasId);
        }

        function renderMonthlyChart(chartDiv, data, chartCanvasId = 'volume-chart-canvas') {
            const { categories, series } = buildSeries(
                data,
                (row) => `${row.year}-${String(row.month).padStart(2, '0')}`,
                monthlyCategories(state.year)
            );
            const cats = categories.map(formatMonthLabel);

            applyChart(chartDiv, buildChartConfig(cats, series, t('Month')), chartCanvasId);
        }

        function buildSeries(data, getCategory, categories) {
            const valuesByLocation = new Map();

            data.forEach((row) => {
                const category = getCategory(row);
                const locationValues = valuesByLocation.get(row.location) || new Map();
                locationValues.set(category, Number(row.consume_m3 ?? 0));
                valuesByLocation.set(row.location, locationValues);
            });

            const locations = orderLocations([...valuesByLocation.keys()]);

            return {
                categories,
                series: locations.map((location) => {
                    const values = valuesByLocation.get(location);
                    return {
                        name: location === VSIP_LOCATION ? 'VSIP' : location,
                        data: categories.map((category) => values.get(category) ?? null)
                    };
                })
            };
        }

        function orderLocations(locations) {
            const ordered = [
                ...locations.filter((location) => location === VSIP_LOCATION),
                ...locations.filter((location) => location !== VSIP_LOCATION)
            ];
            return isPopupWater
                ? ordered.sort((a, b) => getPopupLocationRank(a) - getPopupLocationRank(b))
                : ordered;
        }

        function formatMonthLabel(value) {
            const [year, month] = value.split('-').map(Number);
            return `${MONTH_NAMES[month - 1]?.slice(0, 3) || month} ${year}`;
        }

        function applyChart(chartDiv, config, chartCanvasId = 'volume-chart-canvas') {
            chartDiv.classList.remove('is-empty');
            chartDiv.innerHTML = `<canvas id="${chartCanvasId}"></canvas>`;
            charts.create(chartDiv.id, chartCanvasId, config);
        }

        function renderPopupSharedLegend(rows = []) {
            if (!isPopupWater) return;

            const legend = el('popup-water-shared-legend');
            if (!legend) return;

            const orderedRows = sortLocationsForPopup(rows);
            const fragment = document.createDocumentFragment();
            orderedRows.forEach((row, index) => {
                const color = getLocationColor(row.location, index);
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

            return [...rows].sort(
                (a, b) => getPopupLocationRank(a.location) - getPopupLocationRank(b.location)
            );
        }

        function getPopupLocationRank(location) {
            const index = POPUP_LOCATION_ORDER.indexOf(location);
            return index === -1 ? POPUP_LOCATION_ORDER.length + 1 : index;
        }

        function normalizeLocationKey(location) {
            return String(location ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
        }

        function getLocationColor(location, index = 0) {
            const key = normalizeLocationKey(location);
            return state.colorMap[key] || LOCATION_COLORS[key] || COLORS[index % COLORS.length];
        }

        async function loadReportData() {
            await loadCards();
            await loadChart();
        }

        // ── Utilities ────────────────────────────────────────────────────────────
        function buildUrl(endpoint, params) {
            return withQuery(endpoint, params);
        }

        function selectedLocationsParam() {
            return state.locations.includes('all') ? 'all' : state.locations.join(',');
        }

        function el(id) {
            return document.getElementById(id);
        }

        function formatNum(v, dec = 2) {
            if (v === null || v === undefined || isNaN(v)) return '0';
            return Number(v).toLocaleString('en-US', {
                minimumFractionDigits: dec,
                maximumFractionDigits: dec
            });
        }

        function escapeHtml(text) {
            const d = document.createElement('div');
            d.textContent = String(text);
            return d.innerHTML;
        }

        function showSpinner(container) {
            container.innerHTML = `<div class="loading-spinner"><i class="fas fa-spinner fa-spin fa-2x"></i><p>${t('Loading…')}</p></div>`;
        }

        function showError(container) {
            container.innerHTML = `<div class="error-message">${t('Failed to load data')}</div>`;
        }
    })();
}
