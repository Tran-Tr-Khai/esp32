import { createChartJsFactory } from '../../charts/chart-factory.js';
import { CHART_COLORS } from '../../charts/chart-theme.js';
import { createApiClient } from '../../core/api-client.js';
import { onReady, setText } from '../../core/dom-utils.js';
import {
    buildLocationColorMap,
    createDonutLegendMarkup,
    createElectricityReportCardElement,
    createKwhDonutConfig,
    formatKwh,
    createKwhRankingBarConfig,
    donutCenterTextPlugin
} from './electricity-report-shared.js';

const REFRESH_INTERVAL_MS = 30 * 60 * 1000;
const api = createApiClient();
const charts = createChartJsFactory();

function getCurrentPeriod(now = new Date()) {
    return {
        now,
        month: now.getMonth() + 1,
        year: now.getFullYear()
    };
}

function formatMonthLabel(period) {
    return `${String(period.month).padStart(2, '0')}/${period.year}`;
}

function formatTime(now = new Date()) {
    return now.toLocaleTimeString('en-GB', { hour12: false });
}

function isExcludedSummaryLocation(location) {
    const value = String(location || '').toLowerCase();
    return value.includes('evn') || value.includes('solar');
}

function isOtherLocation(location) {
    return String(location || '').trim().toLowerCase() === 'other';
}

function isSourceLocation(location, sourceName) {
    return String(location || '').trim().toLowerCase() === sourceName;
}

function getCombinedSourceTotal(items) {
    return (items || []).reduce((sum, item) => {
        if (
            isSourceLocation(item.location, 'evn') ||
            isSourceLocation(item.location, 'solar')
        ) {
            return sum + Number(item.monthly_kwh || 0);
        }

        return sum;
    }, 0);
}

function setChartEmptyState(chartKey, container, message) {
    charts.destroy(chartKey);
    container.innerHTML = `<div class="no-data">${message}</div>`;
}

function renderSummaryCards(items) {
    const container = document.getElementById('popup-electric-report-cards');
    if (!container) return;

    container.replaceChildren(
        ...items.map((item) =>
            createElectricityReportCardElement({
                location: item.location,
                color: item.color,
                rank: item.rank,
                monthValue: item.monthly_kwh,
                todayValue: item.today_kwh
            })
        )
    );
}

function renderRankChart(chartKey, canvasId, title, items, colorMap) {
    const container = document.getElementById(canvasId);
    if (!container) return;

    if (!items.length) {
        setChartEmptyState(chartKey, container, 'No ranking data available');
        return;
    }

    container.innerHTML = '<canvas></canvas>';
    const canvas = container.querySelector('canvas');
    charts.create(chartKey, canvas, createKwhRankingBarConfig(
        items.map((item) => item.location),
        items.map((item) => Number(item.monthly_kwh || 0)),
        items.map((item) => colorMap[item.location] || CHART_COLORS.text),
        title
    ));
}

function renderDonutChart(items, colorMap, centerText) {
    const donutContainer = document.getElementById('popup-electric-report-donut');
    if (!donutContainer) return;

    donutContainer.classList.add('popup-electric-report__chart--donut');
    donutContainer.innerHTML = '<canvas></canvas>';
    const donutCanvas = donutContainer.querySelector('canvas');
    const total = items.reduce((sum, item) => sum + Number(item.monthly_kwh || 0), 0);
    const config = createKwhDonutConfig(items, colorMap, total);
    config.plugins = [donutCenterTextPlugin];
    config.options.plugins.donutCenterText = {
        display: true,
        value: centerText?.value || formatKwh(total)
    };
    charts.create('popup-electric-report-donut', donutCanvas, config);
    donutContainer.insertAdjacentHTML(
        'beforeend',
        createDonutLegendMarkup(
            items,
            colorMap,
            total
        )
    );
}

async function loadReport() {
    const period = getCurrentPeriod();
    setText('popup-electric-report-period', formatMonthLabel(period));

    const summaryResponse = await api.get(`/electricity/api/report/all_locations_summary?month=${period.month}&year=${period.year}`);

    const locations = Array.isArray(summaryResponse.locations) ? summaryResponse.locations : [];

    if (!locations.length) {
        setChartEmptyState('popup-electric-report-donut', document.getElementById('popup-electric-report-donut').parentElement, 'No location data available');
        return;
    }

    const sorted = locations
        .map((item) => ({
            location: item.location,
            monthly_cost: Number(item.monthly_cost || 0),
            monthly_kwh: Number(item.monthly_kwh || 0),
            today_kwh: 0
        }))
        .filter((item) => item.monthly_kwh > 0)
        .sort((left, right) => right.monthly_kwh - left.monthly_kwh);

    const todayDate = period.now.toISOString().slice(0, 10);
    const todayResults = await Promise.all(
        sorted.map((item) =>
            api.get(
                `/electricity/api/kpi/cost_summary?location=${encodeURIComponent(item.location)}&date=${todayDate}`
            )
        )
    );

    sorted.forEach((item, index) => {
        item.today_kwh = Number(todayResults[index]?.todayKwh || 0);
    });

    const colorMap = buildLocationColorMap(sorted);
    const visibleLocations = sorted.filter((item) => !isExcludedSummaryLocation(item.location) && !isOtherLocation(item.location));
    const cards = visibleLocations.slice(0, 9).map((item, index) => ({
        ...item,
        color: colorMap[item.location],
        rank: `#${index + 1}`
    }));
    renderSummaryCards(cards);

    const donutItems = visibleLocations;
    const sourceTotal = getCombinedSourceTotal(sorted);
    renderDonutChart(donutItems, colorMap, {
        value: formatKwh(sourceTotal)
    });

    renderRankChart('popup-electric-report-top-high', 'popup-electric-report-top-high', 'Top 4 Highest', visibleLocations.slice(0, 4), colorMap);
    renderRankChart('popup-electric-report-top-low', 'popup-electric-report-top-low', 'Top 4 Lowest', visibleLocations.slice(-4).reverse(), colorMap);
}

function updateClock() {
    setText('popup-electric-report-clock', formatTime());
}

function start() {
    updateClock();
    loadReport().catch((error) => {
        console.error('Failed to load electricity report popup', error);
        const cards = document.getElementById('popup-electric-report-cards');
        if (cards) cards.innerHTML = '<div class="no-data">Failed to load report data</div>';
    });

    const refreshTimer = window.setInterval(() => {
        updateClock();
    }, 1000);

    const dataTimer = window.setInterval(() => {
        loadReport().catch((error) => console.error('Failed to refresh electricity report popup', error));
    }, REFRESH_INTERVAL_MS);

    window.addEventListener('pagehide', () => {
        window.clearInterval(refreshTimer);
        window.clearInterval(dataTimer);
        charts.destroyAll();
    });
}

onReady(start);
