import { createChartJsFactory } from '../../charts/chart-factory.js';
import { selectNonOverlappingChartLabels } from '../../charts/chart-label-layout.js';
import {
    CHART_COLORS,
    chartLegendMarginPlugin,
    createCartesianChartOptions,
    withAlpha
} from '../../charts/chart-theme.js';
import {
    buildLocationColorMap,
    buildElectricityDistributionModel,
    buildDailyConsumptionTrendSeries,
    buildMonthlyConsumptionTrendSeries,
    extractSolarBarValues,
    formatKwh,
    isExcludedReportLocation
} from './report-transformers.js';
import { stackedTotalLabelsPlugin, trendTotalLabelsPlugin } from './report-charts.js';
import {
    renderElectricityCostDistribution,
    renderElectricityCostDistributionEmpty,
    renderElectricityReportCards
} from './report-overview.js';
import {
    MONTH_LABELS_LONG,
    getCurrentYearMonthParts,
    populateMonthSelect,
    populateYearSelect
} from './period-controls.js';
import { createElectricityApiClient } from './api-client.js';
import { createElectricityKpiDetailModal } from './kpi-detail-modal.js';
import { createElectricityReportDataModule } from './report-data.js';
import { createSolarApiClient } from '../solar/solar-api-client.js';
import { toLocalDateKey } from '../../core/date-formatters.js';
import { renderEmptyState } from '../../core/empty-state.js';

const t = (value) => window.AppI18n?.t?.(value) || value;

// Report & Data - Frontend Controller (Redesigned)
(function () {
    'use strict';

    const charts = createChartJsFactory();
    const electricityApi = createElectricityApiClient();
    const solarApi = createSolarApiClient();
    const kpiDetailModal = createElectricityKpiDetailModal();
    const reportDataModule = createElectricityReportDataModule({ api: electricityApi });

    // Cards month filter (month=1-12, year=YYYY; null = current month)
    let cardsMonth = null;
    let cardsYear = null;
    let trendMode = 'day';
    let trendLoadToken = 0;
    let locationLoadToken = 0;
    const trendCache = new Map();
    const TREND_CACHE_TTL_MS = 60_000;
    let trendCacheVersion = 0;

    function getTrendCache(key) {
        const entry = trendCache.get(key);
        if (!entry) return null;
        if (entry.expiresAt <= Date.now()) {
            trendCache.delete(key);
            return null;
        }
        return entry.value;
    }

    function setTrendCache(key, value, cacheVersion = trendCacheVersion) {
        if (cacheVersion !== trendCacheVersion) return;
        trendCache.set(key, {
            value,
            expiresAt: Date.now() + TREND_CACHE_TTL_MS
        });
    }

    // Initialize on page load
    document.addEventListener('DOMContentLoaded', async function () {
        initializeMainTabs();
        initializePeriodPicker();
        initializeTrendControls();
        bindLocationCardDrilldown();
        kpiDetailModal.bind();
        reportDataModule.start();
        loadLocationCards();
        window.addEventListener('app-language-change', () => {
            void loadLocationCards();
            void loadConsumptionTrendChart();
            if (reportDataModule.refreshLocalization) {
                reportDataModule.refreshLocalization();
            }
        });
    });

    function initializeMainTabs() {
        const reportButton = document.getElementById('report-main-tab');
        const dataButton = document.getElementById('data-main-tab');

        reportButton?.addEventListener('click', () => setMainTab('report'));
        dataButton?.addEventListener('click', () => setMainTab('data'));
        setMainTab('report');
    }

    function setMainTab(tab) {
        const reportSection = document.getElementById('report-main-section');
        const dataSection = document.getElementById('data-main-section');
        const reportButton = document.getElementById('report-main-tab');
        const dataButton = document.getElementById('data-main-tab');
        const sourceTabs = document.querySelector('.electricity-report-source-tabs');
        const periodFilters = document.getElementById('electricity-report-period-filters');
        const isData = tab === 'data';

        reportSection?.classList.toggle('is-hidden', isData);
        dataSection?.classList.toggle('is-hidden', !isData);

        reportButton?.classList.toggle('is-active', !isData);
        dataButton?.classList.toggle('is-active', isData);
        sourceTabs?.classList.toggle('is-hidden', !isData);
        periodFilters?.classList.toggle('is-hidden', isData);

        if (isData) {
            reportDataModule.activate();
        }
    }

    /**
     * Initialize the month picker for location cards / donut chart
     */
    function initializePeriodPicker() {
        const monthSelect = document.getElementById('cards-month-select');
        const yearSelect = document.getElementById('cards-year-select');
        if (!monthSelect || !yearSelect) return;

        const current = getCurrentYearMonthParts();
        populateMonthSelect(monthSelect, current.month, {
            monthLabels: MONTH_LABELS_LONG
        });
        populateYearSelect(yearSelect, current.year, {
            startYear: current.year - 3,
            endYear: current.year + 1
        });

        cardsMonth = Number(monthSelect.value) || Number(current.month);
        cardsYear = Number(yearSelect.value) || current.year;

        const onChange = () => {
            cardsMonth = Number(monthSelect.value) || null;
            cardsYear = Number(yearSelect.value) || null;
            trendCacheVersion += 1;
            trendLoadToken += 1;
            loadLocationCards();
        };

        monthSelect.addEventListener('change', onChange);
        yearSelect.addEventListener('change', onChange);
    }

    function initializeTrendControls() {
        const dayButton = document.getElementById('consumption-trend-day-btn');
        const monthButton = document.getElementById('consumption-trend-month-btn');

        if (dayButton) {
            dayButton.addEventListener('click', () => setTrendMode('day'));
        }

        if (monthButton) {
            monthButton.addEventListener('click', () => setTrendMode('month'));
        }

        syncTrendToggleButtons();
    }

    function setTrendMode(mode) {
        const nextMode = mode === 'month' ? 'month' : 'day';
        if (trendMode === nextMode) {
            return;
        }

        trendMode = nextMode;
        syncTrendToggleButtons();
        loadConsumptionTrendChart();
    }

    function syncTrendToggleButtons() {
        const dayButton = document.getElementById('consumption-trend-day-btn');
        const monthButton = document.getElementById('consumption-trend-month-btn');

        if (dayButton) {
            dayButton.classList.toggle('is-active', trendMode === 'day');
        }

        if (monthButton) {
            monthButton.classList.toggle('is-active', trendMode === 'month');
        }
    }

    function getTrendPeriod() {
        const now = new Date();
        const year = cardsYear || now.getFullYear();
        const month = cardsMonth || now.getMonth() + 1;

        return {
            year,
            month,
            yearMonth: `${year}-${String(month).padStart(2, '0')}`
        };
    }

    function setConsumptionTrendNoData(message) {
        const container = document.getElementById('consumption-trend-chart');
        if (!container) return;

        charts.destroy('consumption-trend');
        renderMessage(container, 'no-data', message);
        const qualityNote = document.getElementById('consumption-trend-quality');
        if (qualityNote) {
            qualityNote.textContent = '';
            qualityNote.classList.remove('is-warning');
        }
    }

    function createTrendDataset(label, data, color, { stack = 'meter', order = 1 } = {}) {
        return {
            type: 'bar',
            label,
            data,
            backgroundColor: withAlpha(color, 0.78),
            borderColor: color,
            borderWidth: 0,
            borderRadius: 4,
            borderSkipped: false,
            maxBarThickness: 40,
            stack,
            order
        };
    }

    function formatTrendDelta(value) {
        if (!Number.isFinite(value)) {
            return '--';
        }

        return `${Math.round(value).toLocaleString('vi-VN')}`;
    }

    function createTrendLineDataset(label, data, color) {
        return {
            type: 'line',
            label,
            data,
            borderColor: color,
            backgroundColor: withAlpha(color, 0.12),
            borderWidth: 2,
            fill: false,
            tension: 0.25,
            pointRadius: 3,
            pointHoverRadius: 5,
            pointBackgroundColor: '#ffffff',
            pointBorderColor: color,
            pointBorderWidth: 2,
            order: 0
        };
    }

    function createTrendComparisonValueLabelsPlugin() {
        return {
            id: 'trendComparisonValueLabels',
            afterDatasetsDraw(chart) {
                const meterDatasetIndexes = (chart.data.datasets || [])
                    .map((dataset, index) => (dataset?.type === 'bar' ? index : -1))
                    .filter((index) => index >= 0);
                const comparisonIndex = (chart.data.datasets || []).findIndex(
                    (dataset) => dataset?.type === 'line'
                );
                const meterMetas = meterDatasetIndexes
                    .map((index) => chart.getDatasetMeta(index))
                    .filter((meta) => meta && !meta.hidden);
                const comparisonMeta =
                    comparisonIndex >= 0 ? chart.getDatasetMeta(comparisonIndex) : null;
                const meterDatasets = meterDatasetIndexes.map(
                    (index) => chart.data.datasets?.[index]
                );
                const comparisonDataset =
                    comparisonIndex >= 0 ? chart.data.datasets?.[comparisonIndex] : null;

                if (
                    !comparisonMeta ||
                    comparisonMeta.hidden ||
                    !Array.isArray(comparisonMeta.data) ||
                    !comparisonDataset ||
                    !meterDatasets.length ||
                    !meterMetas.length
                ) {
                    return;
                }

                const { ctx, chartArea } = chart;

                ctx.save();
                ctx.font = '700 10px Inter, sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';

                const candidates = [];
                comparisonMeta.data.forEach((point, index) => {
                    const comparisonValue = Number(comparisonDataset.data?.[index] || 0);
                    const meterValue = meterDatasets.reduce(
                        (total, dataset) => total + Number(dataset?.data?.[index] || 0),
                        0
                    );
                    if (!Number.isFinite(comparisonValue) || comparisonValue <= 0) {
                        return;
                    }

                    const deltaValue = comparisonValue - meterValue;
                    const color = deltaValue > 0 ? '#dc2626' : '#16a34a';
                    const label = formatTrendDelta(deltaValue);
                    const pointPosition = point.tooltipPosition
                        ? point.tooltipPosition()
                        : { x: point.x, y: point.y };
                    const x = Number(pointPosition.x || 0);
                    const y = Number(pointPosition.y || 0);
                    const labelY = Math.max(Number(chartArea?.top || 0) + 12, y - 10);
                    const labelTextWidth = ctx.measureText(label).width;
                    const boxWidth = labelTextWidth + 10;
                    const boxHeight = 18;
                    const boxX = x - boxWidth / 2;
                    const boxY = labelY - boxHeight / 2;

                    candidates.push({
                        index,
                        label,
                        color,
                        x,
                        labelY,
                        bounds: {
                            left: boxX,
                            top: boxY,
                            right: boxX + boxWidth,
                            bottom: boxY + boxHeight
                        },
                        priority: Math.abs(deltaValue)
                    });
                });

                // Keep the most informative deltas when points are too close
                // for every daily value to remain legible on a narrow chart.
                const accepted = selectNonOverlappingChartLabels(candidates, {
                    occupiedBounds: chart.$trendTotalLabelBoxes || []
                });

                accepted.forEach((candidate) => {
                    const { label, color, x, labelY } = candidate;
                    const { left: boxX, top: boxY, right, bottom } = candidate.bounds;
                    const boxWidth = right - boxX;
                    const boxHeight = bottom - boxY;

                    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
                    ctx.strokeStyle = 'transparent';
                    ctx.lineWidth = 0;
                    ctx.beginPath();
                    ctx.moveTo(boxX + 6, boxY);
                    ctx.arcTo(boxX + boxWidth, boxY, boxX + boxWidth, boxY + boxHeight, 6);
                    ctx.arcTo(boxX + boxWidth, boxY + boxHeight, boxX, boxY + boxHeight, 6);
                    ctx.arcTo(boxX, boxY + boxHeight, boxX, boxY, 6);
                    ctx.arcTo(boxX, boxY, boxX + boxWidth, boxY, 6);
                    ctx.closePath();
                    ctx.fill();

                    ctx.fillStyle = color;
                    ctx.fillText(label, x, labelY + 0.5);
                });

                ctx.restore();
            }
        };
    }

    function buildEvnSolarDailyLineValues(evnBreakdownRows, solarDailyValues, labelCount) {
        const count = Number(labelCount) || 0;
        const evnValues = Array(count).fill(0);
        const evnHasData = Array(count).fill(false);
        const solarValues = Array.isArray(solarDailyValues) ? solarDailyValues : [];

        (evnBreakdownRows || []).forEach((row) => {
            const date = String(row.date || '');
            const day = Number.parseInt(date.slice(-2), 10);
            if (!Number.isFinite(day) || day < 1 || day > count) {
                return;
            }
            evnValues[day - 1] += Number(row.kwh || 0);
            evnHasData[day - 1] = true;
        });

        return evnValues.map((value, index) => {
            const solarValue = solarValues[index];
            if (!evnHasData[index] || solarValue == null || !Number.isFinite(Number(solarValue))) {
                return null;
            }
            return value + Number(solarValue);
        });
    }

    function buildEvnSolarMonthlyLineValues(evnYearHistory, solarSeries) {
        const values = Array(12).fill(null);
        const evnMonths = Array.isArray(evnYearHistory?.currentYear)
            ? evnYearHistory.currentYear
            : [];
        const solarValues = Array.isArray(solarSeries) ? solarSeries : [];

        evnMonths.forEach((row) => {
            const month = Number(row.month);
            if (!Number.isFinite(month) || month < 1 || month > 12) {
                return;
            }
            values[month - 1] = row.hasData === true ? Number(row.kwh || 0) : null;
        });

        return values.map((value, index) => {
            const solarValue = solarValues[index];
            if (value == null || solarValue == null || !Number.isFinite(Number(solarValue))) {
                return null;
            }
            return value + Number(solarValue);
        });
    }

    async function loadDailyTrendComparisonValues(period, labelCount) {
        const cacheVersion = trendCacheVersion;
        const cacheKey = `trend-line-day:${period.yearMonth}`;
        const cachedValues = getTrendCache(cacheKey);
        if (cachedValues) {
            return cachedValues;
        }

        const [evnResult, solarResult] = await Promise.allSettled([
            electricityApi.kpis.monthlyBreakdown({ location: 'EVN', yearMonth: period.yearMonth }),
            solarApi.getProductionChart({ mode: 'daily', year: period.year, month: period.month })
        ]);

        const rows = evnResult.status === 'fulfilled' ? evnResult.value?.breakdown || [] : [];
        const failedSources = [
            ...(evnResult.status === 'rejected' ? ['EVN'] : []),
            ...(solarResult.status === 'rejected' ? ['Solar'] : [])
        ];
        const estimated = new Set(
            rows.filter((row) => row.estimated).map((row) => Number(row.date.slice(-2)) - 1)
        );
        const values = buildEvnSolarDailyLineValues(
            rows,
            solarResult.status === 'fulfilled'
                ? extractSolarBarValues(solarResult.value, {
                      length: labelCount,
                      mode: 'daily',
                      missingValue: null
                  })
                : Array(labelCount).fill(null),
            labelCount
        );
        const comparison = { comparisonValues: values, estimatedEvn: estimated, failedSources };
        if (!failedSources.length) setTrendCache(cacheKey, comparison, cacheVersion);
        return comparison;
    }

    async function loadMonthlyTrendComparisonValues(period) {
        const cacheVersion = trendCacheVersion;
        const cacheKey = `trend-line-month:${period.year}`;
        const cachedValues = getTrendCache(cacheKey);
        if (cachedValues) {
            return cachedValues;
        }

        const [evnResult, solarResult] = await Promise.allSettled([
            electricityApi.kpis.yearlyCost({ location: 'EVN', year: period.year }),
            solarApi.getProductionChart({ mode: 'monthly', year: period.year })
        ]);

        const history = evnResult.status === 'fulfilled' ? evnResult.value : null;
        const failedSources = [
            ...(evnResult.status === 'rejected' ? ['EVN'] : []),
            ...(solarResult.status === 'rejected' ? ['Solar'] : [])
        ];
        const estimated = new Set(
            (history?.currentYear || []).filter((row) => row.estimated).map((row) => row.month - 1)
        );
        const values = buildEvnSolarMonthlyLineValues(
            history,
            solarResult.status === 'fulfilled'
                ? extractSolarBarValues(solarResult.value, {
                      length: 12,
                      mode: 'monthly',
                      missingValue: null
                  })
                : Array(12).fill(null)
        );
        const comparison = { comparisonValues: values, estimatedEvn: estimated, failedSources };
        if (!failedSources.length) setTrendCache(cacheKey, comparison, cacheVersion);
        return comparison;
    }

    function renderConsumptionTrendChart(series) {
        const container = document.getElementById('consumption-trend-chart');
        if (!container) return;

        if (!series || !Array.isArray(series.labels) || series.labels.length === 0) {
            setConsumptionTrendNoData(t('No consumption trend data available'));
            return;
        }
        const formatIntervalCount = (label, count) =>
            `${t(label)}: ${count} ${t(count === 1 ? 'interval' : 'intervals')}`;
        if (series.dataStatus === 'incomplete') {
            const sources = Array.isArray(series.missingSources) ? series.missingSources : [];
            const count = (series.missingIntervals || []).reduce((sum, n) => sum + Number(n || 0), 0);
            const message = [t('Incomplete electricity data for the selected period'),
                count ? formatIntervalCount('Missing', count) : ''].filter(Boolean).join(' \u00b7 ');
            setConsumptionTrendNoData(sources.length ? `${message}: ${sources.join(', ')}` : message);
            return;
        }
        if (series.dataStatus === 'error') {
            setConsumptionTrendNoData(t('Failed to load trend data'));
            return;
        }
        if (series.dataStatus === 'empty') {
            setConsumptionTrendNoData(t('No consumption trend data available'));
            return;
        }

        const canvas = document.createElement('canvas');
        canvas.id = 'consumption-trend-chart-canvas';
        container.replaceChildren(canvas);
        container.style.position = 'relative';

        const actualValues = Array.isArray(series.actualValues)
            ? series.actualValues
            : series.values || [];
        const estimatedValues = Array.isArray(series.estimatedValues)
            ? series.estimatedValues
            : Array(actualValues.length).fill(0);
        const estimatedIntervals = Array.isArray(series.estimatedIntervals)
            ? series.estimatedIntervals
            : Array(actualValues.length).fill(0);
        const missingIntervals = Array.isArray(series.missingIntervals)
            ? series.missingIntervals
            : Array(actualValues.length).fill(0);
        if (
            ![...actualValues, ...estimatedValues, ...(series.comparisonValues || [])].some(
                Number.isFinite
            )
        ) {
            setConsumptionTrendNoData(t('No consumption trend data available'));
            return;
        }
        const estimatedPeriodCount = estimatedValues.filter((value) => Number(value) > 0).length;
        const estimatedIntervalCount = estimatedIntervals.reduce(
            (total, value) => total + (Number(value) || 0),
            0
        );
        const missingIntervalCount = missingIntervals.reduce(
            (total, value) => total + (Number(value) || 0),
            0
        );
        const qualityNote = document.getElementById('consumption-trend-quality');
        if (qualityNote) {
            const qualityParts = [formatIntervalCount('Estimated', estimatedIntervalCount)];
            if (estimatedPeriodCount > 0) {
                qualityParts.push(`${t('Affected periods')}: ${estimatedPeriodCount}`);
            }
            if (missingIntervalCount > 0) {
                qualityParts.push(formatIntervalCount('Missing', missingIntervalCount));
            }
            if (series.incompleteMonths?.length) {
                qualityParts.push(`${t('Incomplete data in')}: ${series.incompleteMonths.join(', ')}`);
            }
            if (series.failedMonths?.length) {
                qualityParts.push(`${t('Failed to load data in')}: ${series.failedMonths.join(', ')}`);
            }
            if (series.failedSources?.length) {
                qualityParts.push(`${t('Failed to load data')}: ${series.failedSources.join(', ')}`);
            }
            if (series.estimatedEvn?.size) {
                const labels = [...series.estimatedEvn].map((i) => series.labels[i]);
                qualityParts.push(`EVN - ${t('Estimated')}: ${labels.join(', ')}`);
            }
            qualityNote.textContent = qualityParts.join(' · ');
            qualityNote.classList.toggle(
                'is-warning',
                missingIntervalCount > 0 ||
                    Boolean(series.incompleteMonths?.length) ||
                    Boolean(series.failedMonths?.length) ||
                    Boolean(series.failedSources?.length)
            );
        }

        const options = createCartesianChartOptions({
            showLegend: true,
            yTitle: series.yTitle || 'Energy (kWh)'
        });
        options.scales.x.title = {
            display: Boolean(series.xTitle),
            text: series.xTitle,
            color: CHART_COLORS.text
        };
        options.scales.y.title = {
            display: Boolean(series.yTitle),
            text: series.yTitle,
            color: CHART_COLORS.text
        };
        options.scales.y.ticks.callback = (value) => formatDecimal(value, 1);
        options.scales.x.stacked = true;
        options.scales.y.stacked = true;
        options.plugins.tooltip.callbacks = {
            afterLabel: ({ dataset, dataIndex }) =>
                dataset.type === 'line' && series.estimatedEvn?.has(dataIndex)
                    ? 'EVN - ' + t('Estimated')
                    : '',
            label: (context) => ` ${t(context.dataset.label)}: ${formatKwh(context.parsed.y)}`
        };
        options.plugins.trendTotalLabels = {
            labelOffset: 0,
            smallBarOffset: 4,
            smallBarThreshold: 20
        };
        options.layout = {
            padding: {
                top: 8
            }
        };

        const datasets = [
            createTrendDataset(t('Actual meter'), actualValues, '#5b8fd1', {
                stack: 'meter',
                order: 2
            }),
            createTrendDataset(t('Estimated'), estimatedValues, '#f59e0b', {
                stack: 'meter',
                order: 2
            }),
            createTrendLineDataset(t('EVN + Solar'), series.comparisonValues || [], '#94a3b8')
        ];

        charts.create('consumption-trend', 'consumption-trend-chart-canvas', {
            type: 'bar',
            data: {
                labels: series.labels,
                datasets
            },
            options,
            plugins: [
                chartLegendMarginPlugin,
                trendTotalLabelsPlugin,
                createTrendComparisonValueLabelsPlugin()
            ]
        });
    }

    async function loadConsumptionTrendChart() {
        const container = document.getElementById('consumption-trend-chart');
        const period = getTrendPeriod();
        const periodLabel = document.getElementById('consumption-trend-period');
        if (!container) return;

        const loadToken = ++trendLoadToken;
        const cacheVersion = trendCacheVersion;

        try {
            if (trendMode === 'month') {
                const cacheKey = `trend-month:${period.year}`;
                let yearSeries = getTrendCache(cacheKey);
                if (!yearSeries) {
                    const requests = Array.from({ length: 12 }, (_, index) => {
                        const monthKey = `${period.year}-${String(index + 1).padStart(2, '0')}`;
                        const monthCacheKey = `trend-day:${monthKey}`;
                        const cachedResponse = getTrendCache(monthCacheKey);
                        if (cachedResponse) {
                            return Promise.resolve(cachedResponse);
                        }

                        return electricityApi.consumption.month(monthKey).then((response) => {
                            setTrendCache(monthCacheKey, response, cacheVersion);
                            return response;
                        });
                    });

                    const settledResponses = await Promise.allSettled(requests);
                    const responses = settledResponses.map((result) =>
                        result.status === 'fulfilled'
                            ? result.value
                            : { hasData: false, dataStatus: 'error' }
                    );
                    yearSeries = buildMonthlyConsumptionTrendSeries(responses);
                    if (!yearSeries.failedMonths?.length) {
                        setTrendCache(cacheKey, yearSeries, cacheVersion);
                    }
                }

                if (loadToken !== trendLoadToken) return;
                const comparison = await loadMonthlyTrendComparisonValues(period);
                if (loadToken !== trendLoadToken) return;
                const displaySeries = { ...yearSeries, ...comparison };
                if (periodLabel) periodLabel.textContent = `${t('Year')}: ${period.year}`;
                renderConsumptionTrendChart(displaySeries);
                return;
            }

            const cacheKey = `trend-day:${period.yearMonth}`;
            let monthResponse = getTrendCache(cacheKey);
            if (!monthResponse) {
                monthResponse = await electricityApi.consumption.month(period.yearMonth);
                setTrendCache(cacheKey, monthResponse, cacheVersion);
            }

            if (loadToken !== trendLoadToken) return;
            const dailySeries = buildDailyConsumptionTrendSeries(monthResponse);
            const comparison = await loadDailyTrendComparisonValues(
                period,
                dailySeries.labels?.length || 0
            );
            if (loadToken !== trendLoadToken) return;
            if (periodLabel)
                periodLabel.textContent = `${t('Month')}: ${String(period.month).padStart(2, '0')}/${period.year}`;
            renderConsumptionTrendChart({ ...dailySeries, ...comparison });
        } catch (error) {
            if (loadToken !== trendLoadToken) return;
            console.error('Error loading consumption trend chart:', error);
            setConsumptionTrendNoData(t('Failed to load trend data'));
        }
    }

    /** Load location cards with monthly summary. */
    async function loadLocationCards() {
        const container = document.getElementById('location-cards-grid');
        if (!container) return;

        const loadToken = ++locationLoadToken;

        try {
            renderMessage(
                container,
                'loading-spinner',
                t('Loading...'),
                'fas fa-spinner fa-spin fa-2x'
            );

            const data = await electricityApi.reports.locationsSummary({
                month: cardsMonth,
                year: cardsYear
            });
            if (loadToken !== locationLoadToken) return;

            const locations = (Array.isArray(data?.locations) ? data.locations : []).filter(
                (item) => !isExcludedReportLocation(item?.location)
            );
            if (locations.length > 0) {
                const todayDate = toLocalDateKey();
                const solarTodayKwh = await loadSolarTodayKwh(todayDate);
                if (loadToken !== locationLoadToken) return;

                const todaySummaryResults = await Promise.allSettled(
                    locations.map((loc) => {
                        const location = loc.location || '';
                        return electricityApi.kpis.costSummary({ location, date: todayDate });
                    })
                );
                if (loadToken !== locationLoadToken) return;

                const locationSummaries = locations.map((item, index) => {
                    const result = todaySummaryResults[index];
                    const isSolarLocation = String(item.location || '')
                        .trim()
                        .toLowerCase()
                        .includes('solar');
                    return {
                        ...item,
                        today_kwh: isSolarLocation
                            ? solarTodayKwh
                            : result?.status === 'fulfilled'
                              ? Number(result.value?.todayKwh || 0)
                              : 0
                    };
                });
                const evnTodayKwh = locationSummaries.reduce((sum, item) => {
                    const name = String(item.location || '').toLowerCase();
                    if (!name.includes('evn')) {
                        return sum;
                    }
                    return sum + Number(item.today_kwh || 0);
                }, 0);
                const distribution = buildElectricityDistributionModel(locationSummaries, {
                    sourceTodayKwh: evnTodayKwh + solarTodayKwh
                });
                const otherSummary = distribution.other;

                // Generate color map for all locations (including Other)
                const colorMap = buildLocationColorMap([...locationSummaries, otherSummary]);

                const cardItems = locationSummaries.map((loc) => ({
                    ...loc,
                    rank: '',
                    color: colorMap[loc.location] || '#95a5a6',
                    drilldown: true
                }));

                cardItems.push({
                    ...otherSummary,
                    color: colorMap['Other'] || '#95a5a6'
                });
                renderElectricityReportCards(container, cardItems);

                // Render donut with kWh total and color map (donut slices include Other)
                try {
                    renderElectricityCostDistribution({
                        chartFactory: charts,
                        chartKey: 'cost-distribution',
                        container: document.getElementById('cost-distribution-chart'),
                        items: distribution.items,
                        colorMap,
                        totalKwh: distribution.totalKwh,
                        reportLayout: true,
                        emptyMessage: t('No consumption data available')
                    });
                } catch (e) {
                    console.warn('Cost distribution chart failed:', e);
                }

                await loadConsumptionTrendChart().catch((error) => {
                    console.warn('Consumption trend chart failed:', error);
                });
            } else {
                renderMessage(container, 'no-data', t('No location data available'));
                setCostDistributionNoData(
                    document.getElementById('cost-distribution-chart'),
                    t('No location data available')
                );
                await loadConsumptionTrendChart().catch((error) => {
                    console.warn('Consumption trend chart failed:', error);
                });
            }
        } catch (err) {
            if (loadToken !== locationLoadToken) return;
            console.error('Error loading location cards:', err);
            renderMessage(container, 'error-message', t('Failed to load location data'));
            setCostDistributionNoData(
                document.getElementById('cost-distribution-chart'),
                t('Failed to load location data')
            );
            await loadConsumptionTrendChart().catch((error) => {
                console.warn('Consumption trend chart failed:', error);
            });
        }
    }

    function bindLocationCardDrilldown() {
        const container = document.getElementById('location-cards-grid');
        if (!container) {
            return;
        }

        container.addEventListener('click', (event) => {
            const card = event.target.closest('.popup-electric-report__card[data-location]');
            if (!card) {
                return;
            }

            const location = card.dataset.location;
            if (!location || String(location).trim().toLowerCase() === 'other') {
                return;
            }

            kpiDetailModal.open(location);
        });

        container.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter' && event.key !== ' ') {
                return;
            }

            const card = event.target.closest('.popup-electric-report__card[data-location]');
            if (!card || card.dataset.drilldown !== 'true') {
                return;
            }

            event.preventDefault();
            kpiDetailModal.open(card.dataset.location);
        });
    }

    async function loadSolarTodayKwh(date) {
        try {
            const json = await solarApi.getTodayGeneration(date);
            if (json && json.total !== undefined) {
                return Math.max(0, Number(json.total || 0));
            }

            return 0;
        } catch (err) {
            console.warn('Error loading solar today kWh:', err);
            return 0;
        }
    }

    function formatDecimal(num, digits = 1) {
        if (num === null || num === undefined || isNaN(num)) return '--';
        return Number(num).toLocaleString('vi-VN', {
            minimumFractionDigits: digits,
            maximumFractionDigits: digits
        });
    }

    function renderMessage(container, className, message, iconClass = '') {
        if (className === 'no-data') {
            const isChart = container.classList.contains('chart-container');
            renderEmptyState(container, message, {
                variant: isChart ? 'chart' : 'panel',
                className: 'no-data'
            });
            return;
        }

        const state = document.createElement('div');
        state.className = className;

        if (iconClass) {
            const icon = document.createElement('i');
            icon.className = iconClass;
            state.appendChild(icon);
        }

        const text = document.createElement(iconClass ? 'p' : 'span');
        text.textContent = message;
        state.appendChild(text);
        container.replaceChildren(state);
    }

    function setCostDistributionNoData(container, message) {
        renderElectricityCostDistributionEmpty({
            chartFactory: charts,
            chartKey: 'cost-distribution',
            container,
            message
        });
    }
})();
