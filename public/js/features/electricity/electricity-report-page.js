import { createChartJsFactory } from '/js/charts/chart-factory.js';
import {
    CHART_COLORS,
    chartLegendMarginPlugin,
    createCartesianChartOptions,
    withAlpha
} from '/js/charts/chart-theme.js';
import {
    buildLocationColorMap,
    buildOtherSummaryLocation,
    buildDailyConsumptionTrendSeries,
    buildMonthlyConsumptionTrendSeries,
    createDonutLegendMarkup,
    createElectricityReportCardElement,
    createKwhDonutConfig,
    formatKwh,
    donutCenterTextPlugin,
    stackedTotalLabelsPlugin,
    trendTotalLabelsPlugin
} from './electricity-report-shared.js';
import {
    MONTH_LABELS_LONG,
    getCurrentYearMonthParts,
    populateMonthSelect,
    populateYearSelect
} from './electricity-period-controls.js';
import { createElectricityApiClient } from './electricity-api-client.js';
import { createElectricityKpiDetailModal } from './electricity-kpi-detail-modal.js';
import { createElectricityReportDataModule } from './electricity-report-data.js';
import { createSolarApiClient } from '../solar/solar-api-client.js';

// Report & Data - Frontend Controller (Redesigned)
(function() {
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
    const trendCache = new Map();

    // Initialize on page load
    document.addEventListener('DOMContentLoaded', async function() {
        initializeMainTabs();
        initializePeriodPicker();
        initializeTrendControls();
        document.getElementById('refresh-all-cards')?.addEventListener('click', loadLocationCards);
        bindLocationCardDrilldown();
        kpiDetailModal.bind();
        reportDataModule.start();
        loadLocationCards();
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
        const isData = tab === 'data';

        reportSection?.classList.toggle('is-hidden', isData);
        dataSection?.classList.toggle('is-hidden', !isData);

        reportButton?.classList.toggle('is-active', !isData);
        dataButton?.classList.toggle('is-active', isData);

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
        container.innerHTML = `<div class="no-data">${message}</div>`;
    }

    function createTrendDataset(label, data, color) {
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
            order: 1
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
                const meterMeta = chart.getDatasetMeta(0);
                const comparisonMeta = chart.getDatasetMeta(1);
                const meterDataset = chart.data.datasets?.[0];
                const comparisonDataset = chart.data.datasets?.[1];

                if (
                    !meterMeta ||
                    !comparisonMeta ||
                    meterMeta.hidden ||
                    comparisonMeta.hidden ||
                    !Array.isArray(comparisonMeta.data) ||
                    !comparisonDataset ||
                    !meterDataset
                ) {
                    return;
                }

                const { ctx, chartArea } = chart;

                ctx.save();
                ctx.font = '700 10px Inter, sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';

                comparisonMeta.data.forEach((point, index) => {
                    const comparisonValue = Number(comparisonDataset.data?.[index] || 0);
                    const meterValue = Number(meterDataset.data?.[index] || 0);
                    if (!Number.isFinite(comparisonValue) || comparisonValue <= 0) {
                        return;
                    }

                    const deltaValue = comparisonValue - meterValue;
                    const color = deltaValue > 0 ? '#dc2626' : '#16a34a';
                    const label = formatTrendDelta(deltaValue);
                    const pointPosition = point.tooltipPosition ? point.tooltipPosition() : { x: point.x, y: point.y };
                    const x = Number(pointPosition.x || 0);
                    const y = Number(pointPosition.y || 0);
                    const labelY = Math.max(Number(chartArea?.top || 0) + 12, y - 10);
                    const labelTextWidth = ctx.measureText(label).width;
                    const boxWidth = labelTextWidth + 10;
                    const boxHeight = 18;
                    const boxX = x - boxWidth / 2;
                    const boxY = labelY - boxHeight / 2;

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

    function sumArray(values) {
        return (values || []).reduce((sum, value) => sum + Number(value || 0), 0);
    }

    function buildEvnSolarDailyLineValues(evnBreakdownRows, solarDailyValues, labelCount) {
        const count = Number(labelCount) || 0;
        const evnValues = Array(count).fill(0);
        const solarValues = Array.isArray(solarDailyValues) ? solarDailyValues : [];

        (evnBreakdownRows || []).forEach((row) => {
            const date = String(row.date || '');
            const day = Number.parseInt(date.slice(-2), 10);
            if (!Number.isFinite(day) || day < 1 || day > count) {
                return;
            }
            evnValues[day - 1] += Number(row.kwh || 0);
        });

        return evnValues.map((value, index) => value + Number(solarValues[index] || 0));
    }

    function buildEvnSolarMonthlyLineValues(evnYearHistory, solarSeries) {
        const values = Array(12).fill(0);
        const evnMonths = Array.isArray(evnYearHistory?.currentYear) ? evnYearHistory.currentYear : [];
        const solarValues = Array.isArray(solarSeries) ? solarSeries : [];

        evnMonths.forEach((row) => {
            const month = Number(row.month);
            if (!Number.isFinite(month) || month < 1 || month > 12) {
                return;
            }
            values[month - 1] += Number(row.kwh || 0);
        });

        return values.map((value, index) => value + Number(solarValues[index] || 0));
    }

    function extractSolarDailyTotal(response) {
        return Number(response?.data?.meter_production_kwh || response?.data?.total_meter_kwh || 0);
    }

    function extractSolarMonthlyTotal(response) {
        return Number(response?.data?.total_meter_kwh || response?.data?.meter_production_kwh || 0);
    }

    async function loadDailyTrendComparisonValues(period, labelCount) {
        const cacheKey = `trend-line-day:${period.yearMonth}`;
        const cachedValues = trendCache.get(cacheKey);
        if (cachedValues) {
            return cachedValues;
        }

        const daysInMonth = Number(labelCount) || 0;
        const [evnResponse, solarResponses] = await Promise.all([
            electricityApi.getKpiMonthlyDailyBreakdown({ location: 'EVN', yearMonth: period.yearMonth }),
            Promise.all(
                Array.from({ length: daysInMonth }, (_, index) => {
                    const day = String(index + 1).padStart(2, '0');
                    const date = `${period.yearMonth}-${day}`;
                    return solarApi.getDailyKpi(date).then((response) => extractSolarDailyTotal(response));
                })
            )
        ]);

        const values = buildEvnSolarDailyLineValues(
            evnResponse?.breakdown || [],
            solarResponses || [],
            labelCount
        );
        trendCache.set(cacheKey, values);
        return values;
    }

    async function loadMonthlyTrendComparisonValues(period) {
        const cacheKey = `trend-line-month:${period.year}`;
        const cachedValues = trendCache.get(cacheKey);
        if (cachedValues) {
            return cachedValues;
        }

        const solarRequests = Array.from({ length: 12 }, (_, index) => {
            const month = index + 1;
            return solarApi.getMonthlyKpi(period.year, month).then((response) => extractSolarMonthlyTotal(response));
        });

        const [evnResponse, solarResponse] = await Promise.all([
            electricityApi.getKpiYearlyCostHistory({ location: 'EVN', year: period.year }),
            Promise.all(solarRequests)
        ]);

        const values = buildEvnSolarMonthlyLineValues(evnResponse, solarResponse || []);
        trendCache.set(cacheKey, values);
        return values;
    }

    function renderConsumptionTrendChart(series) {
        const container = document.getElementById('consumption-trend-chart');
        if (!container) return;

        if (!series || !Array.isArray(series.labels) || series.labels.length === 0) {
            setConsumptionTrendNoData('No consumption trend data available');
            return;
        }

        container.innerHTML = '<canvas id="consumption-trend-chart-canvas"></canvas>';
        container.style.position = 'relative';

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
        options.plugins.tooltip.callbacks = {
            label: (context) => ` ${context.dataset.label}: ${formatKwh(context.parsed.y)}`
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
            createTrendDataset('Meter', series.values || [], '#5b8fd1'),
            createTrendLineDataset('EVN + Solar', series.comparisonValues || [], '#94a3b8')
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

        try {
            if (trendMode === 'month') {
                const cacheKey = `trend-month:${period.year}`;
                let yearSeries = trendCache.get(cacheKey);
                if (!yearSeries) {
                    const requests = Array.from({ length: 12 }, (_, index) => {
                        const monthKey = `${period.year}-${String(index + 1).padStart(2, '0')}`;
                        const monthCacheKey = `trend-day:${monthKey}`;
                        const cachedResponse = trendCache.get(monthCacheKey);
                        if (cachedResponse) {
                            return Promise.resolve(cachedResponse);
                        }

                        return electricityApi.getConsumptionMonth(monthKey).then((response) => {
                            trendCache.set(monthCacheKey, response);
                            return response;
                        });
                    });

                    const responses = await Promise.all(requests);
                    yearSeries = buildMonthlyConsumptionTrendSeries(responses);
                    trendCache.set(cacheKey, yearSeries);
                }

                if (loadToken !== trendLoadToken) return;
                yearSeries.comparisonValues = await loadMonthlyTrendComparisonValues(period);
                if (loadToken !== trendLoadToken) return;
                if (periodLabel) periodLabel.textContent = `Year: ${period.year}`;
                renderConsumptionTrendChart(yearSeries);
                return;
            }

            const cacheKey = `trend-day:${period.yearMonth}`;
            let monthResponse = trendCache.get(cacheKey);
            if (!monthResponse) {
                monthResponse = await electricityApi.getConsumptionMonth(period.yearMonth);
                trendCache.set(cacheKey, monthResponse);
            }

            if (loadToken !== trendLoadToken) return;
            const dailySeries = buildDailyConsumptionTrendSeries(monthResponse);
            dailySeries.comparisonValues = await loadDailyTrendComparisonValues(
                period,
                dailySeries.labels?.length || 0
            );
            if (loadToken !== trendLoadToken) return;
            if (periodLabel) periodLabel.textContent = `Month: ${String(period.month).padStart(2, '0')}/${period.year}`;
            renderConsumptionTrendChart(dailySeries);
        } catch (error) {
            console.error('Error loading consumption trend chart:', error);
            setConsumptionTrendNoData('Failed to load trend data');
        }
    }

    /**
     * Initialize Flatpickr date pickers
     */
    /**
     * Load location cards with monthly summary
     */
    async function loadLocationCards() {
        const container = document.getElementById('location-cards-grid');
        
        try {
            container.innerHTML = '<div class="loading-spinner"><i class="fas fa-spinner fa-spin fa-2x"></i><p>Loading...</p></div>';

            const data = await electricityApi.getReportAllLocationsSummary({
                month: cardsMonth,
                year: cardsYear
            });

            if (data.locations && data.locations.length > 0) {
                const todayDate = new Date().toISOString().slice(0, 10);
                const solarTodayKwh = await loadSolarTodayKwh(todayDate);
                const todaySummaryResults = await Promise.all(
                    data.locations.map((loc) => {
                        const location = loc.location || '';
                        return electricityApi.getKpiCostSummary({ location, date: todayDate });
                    })
                );
                
                const locsWithOther = data.locations.map((item, index) => {
                    const isSolarLocation = String(item.location || '').trim().toLowerCase().includes('solar');
                    return {
                        ...item,
                        today_kwh: isSolarLocation
                            ? solarTodayKwh
                            : Number(todaySummaryResults[index]?.todayKwh || 0)
                    };
                });
                const evnTodayKwh = locsWithOther.reduce((sum, item) => {
                    const name = String(item.location || '').toLowerCase();
                    if (!name.includes('evn')) {
                        return sum;
                    }
                    return sum + Number(item.today_kwh || 0);
                }, 0);
                const otherSummary = buildOtherSummaryLocation(locsWithOther, {
                    sourceTodayKwh: evnTodayKwh + solarTodayKwh
                });
                const locsForChart = [...locsWithOther, otherSummary];

                // Generate color map for all locations (including Other)
                const colorMap = buildLocationColorMap(locsForChart);

                container.innerHTML = '';
                data.locations.forEach((loc, index) => {
                    const color = colorMap[loc.location] || '#95a5a6';
                    const isSolarLocation = String(loc.location || '').trim().toLowerCase().includes('solar');
                    const card = createLocationCard({
                        ...loc,
                        today_kwh: isSolarLocation
                            ? solarTodayKwh
                            : Number(todaySummaryResults[index]?.todayKwh || 0)
                    }, color);
                    container.appendChild(card);
                });

                // Add Other card with its assigned color (always show)
                const otherColor = colorMap['Other'] || '#95a5a6';
                const otherCard = createOtherCardComputed(
                    otherSummary.monthly_kwh,
                    otherSummary.today_kwh,
                    otherColor
                );
                container.appendChild(otherCard);

                // Render donut with kWh total and color map (donut slices include Other)
                try {
                    const donutLocations = locsForChart.filter((item) => item && item.location && !item.location.toString().toLowerCase().includes('evn') && !item.location.toString().toLowerCase().includes('solar'));
                    const donutTotal = donutLocations.reduce((sum, item) => sum + Number(item.monthly_kwh || 0), 0);
                    renderCostDistributionChart(donutLocations, donutTotal, colorMap);
                } catch (e) {
                    console.warn('Cost distribution chart failed:', e);
                }

                await loadConsumptionTrendChart().catch((error) => {
                    console.warn('Consumption trend chart failed:', error);
                });
            } else {
                container.innerHTML = '<div class="no-data">No location data available</div>';
                await loadConsumptionTrendChart().catch((error) => {
                    console.warn('Consumption trend chart failed:', error);
                });
            }
        } catch (err) {
            console.error('Error loading location cards:', err);
            container.innerHTML = '<div class="error-message">Failed to load location data</div>';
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

    /**
     * Create a location card element with assigned color
     */
    function createLocationCard(location, color) {
        const card = createElectricityReportCardElement({
            location: escapeHtml(location.location),
            color,
            rank: '',
            monthValue: location.monthly_kwh,
            todayValue: location.today_kwh
        });
        card.dataset.drilldown = 'true';
        card.setAttribute('role', 'button');
        card.tabIndex = 0;
        return card;
    }

    /**
     * Create an "Other" card using computed kWh only (no cost shown)
     */
    function createOtherCardComputed(monthlyKwh, todayKwh, color) {
        return createElectricityReportCardElement({
            location: 'Other',
            color,
            rank: '',
            monthValue: monthlyKwh,
            todayValue: todayKwh
        });
    }

    async function loadSolarTodayKwh(date) {
        try {
            const json = await solarApi.getGenerationToday(date);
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

    function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    function setCostDistributionNoData(container, message) {
        charts.destroy('cost-distribution');
        container.innerHTML = `<div class="no-data">${message}</div>`;
    }

    function prepareCostDistributionCanvas(container) {
        container.innerHTML = '<canvas id="cost-distribution-chart-canvas"></canvas>';
    }

    // Render donut using Chart.js; expects array with Other included and color map
    function renderCostDistributionChart(locations, totalKwh, colorMap) {
        const container = document.getElementById('cost-distribution-chart');
        if (!container) return;

        container.classList.add('popup-electric-report__chart--donut', 'popup-electric-report__chart--donut--report');

        // Match the popup chart: show real site locations plus Other, but not EVN / Solar.
        const subs = (locations || []).filter((l) => {
            if (!l || !l.location) return false;
            const name = l.location.toString().toLowerCase();
            return !name.includes('evn') && !name.includes('solar');
        });

        if (subs.length === 0) {
            setCostDistributionNoData(container, 'No sub-location data available');
            return;
        }

        // Prepare {label, kwh} and sort descending
        const items = subs.map(l => ({ label: l.location, kwh: Number(l.monthly_kwh || 0) })).filter(i => i.kwh > 0);
        if (items.length === 0) {
            setCostDistributionNoData(container, 'No consumption data available');
            return;
        }

        items.sort((a, b) => b.kwh - a.kwh);

        const labels = items.map(i => i.label);

        // Use color map
        const colors = labels.map(label => colorMap[label] || '#95a5a6');

        prepareCostDistributionCanvas(container);
        container.insertAdjacentHTML(
            'beforeend',
            createDonutLegendMarkup(
                items.map((item) => ({ location: item.label, monthly_kwh: item.kwh })),
                colorMap,
                totalKwh
            )
        );
        const config = createKwhDonutConfig(
            items.map((item) => ({ location: item.label, monthly_kwh: item.kwh })),
            Object.fromEntries(labels.map((label, index) => [label, colors[index]])),
            totalKwh
        );
        config.plugins = [donutCenterTextPlugin];
        config.options.plugins.donutCenterText = {
            display: true,
            value: formatKwh(totalKwh)
        };

        charts.create('cost-distribution', 'cost-distribution-chart-canvas', config);
    }

})();
