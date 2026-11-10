import { createChartJsFactory } from '../../charts/chart-factory.js';
import { CHART_COLORS } from '../../charts/chart-theme.js';
import { onReady, setText } from '../../core/dom-utils.js';
import {
    buildLocationColorMap,
    buildOtherSummaryLocation,
    formatKwh,
    isExcludedReportLocation
} from './report-transformers.js';
import {
    createDonutLegendElement,
    createElectricityReportCardElement
} from './report-components.js';
import {
    createKwhDonutConfig,
    createKwhRankingBarConfig,
    donutCenterTextPlugin
} from './report-charts.js';
import { createElectricityApiClient } from './api-client.js';
import { createSolarApiClient } from '../solar/solar-api-client.js';
import { toLocalDateKey } from '../../core/date-formatters.js';

const REFRESH_INTERVAL_MS = 30 * 60 * 1000;
const api = createElectricityApiClient();
const solarApi = createSolarApiClient();
const charts = createChartJsFactory();
const t = (value) => globalThis.AppI18n?.t?.(value) || value;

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
    return (
        String(location || '')
            .trim()
            .toLowerCase() === 'other'
    );
}

function isSourceLocation(location, sourceName) {
    return (
        String(location || '')
            .trim()
            .toLowerCase() === sourceName
    );
}

function getCombinedSourceTotal(items) {
    return (items || []).reduce((sum, item) => {
        if (isSourceLocation(item.location, 'evn') || isSourceLocation(item.location, 'solar')) {
            return sum + Number(item.monthly_kwh || 0);
        }

        return sum;
    }, 0);
}

function setChartEmptyState(chartKey, container, message) {
    charts.destroy(chartKey);
    if (!container) return;

    const emptyState = document.createElement('div');
    emptyState.className = 'no-data';
    emptyState.textContent = message;
    container.replaceChildren(emptyState);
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

function renderRankChart(chartKey, canvasId, title, items, colorMap, valueKey = 'monthly_kwh') {
    const container = document.getElementById(canvasId);
    if (!container) return;

    if (!items.length) {
        setChartEmptyState(chartKey, container, t('No ranking data available'));
        return;
    }

    const canvas = document.createElement('canvas');
    container.replaceChildren(canvas);
    charts.create(
        chartKey,
        canvas,
        createKwhRankingBarConfig(
            items.map((item) => item.location),
            items.map((item) => Number(item?.[valueKey] || 0)),
            items.map((item) => colorMap[item.location] || CHART_COLORS.text),
            title
        )
    );
}

function renderDonutChart(items, colorMap, centerText) {
    const donutContainer = document.getElementById('popup-electric-report-donut');
    if (!donutContainer) return;

    donutContainer.classList.add('popup-electric-report__chart--donut');
    const donutCanvas = document.createElement('canvas');
    donutContainer.replaceChildren(donutCanvas);
    const total = items.reduce((sum, item) => sum + Number(item.monthly_kwh || 0), 0);
    const config = createKwhDonutConfig(items, colorMap, total);
    config.plugins = [donutCenterTextPlugin];
    config.options.plugins.donutCenterText = {
        display: true,
        value: centerText?.value || formatKwh(total)
    };
    charts.create('popup-electric-report-donut', donutCanvas, config);
    donutContainer.appendChild(createDonutLegendElement(items, colorMap, total));
}

async function loadReport() {
    const loadToken = ++reportLoadToken;
    const period = getCurrentPeriod();
    setText('popup-electric-report-period', formatMonthLabel(period));

    const summaryResponse = await api.reports.locationsSummary({
        month: period.month,
        year: period.year
    });
    if (loadToken !== reportLoadToken) return;

    const locations = Array.isArray(summaryResponse.locations) ? summaryResponse.locations : [];

    if (!locations.length) {
        showReportState(t('No location data available'));
        return;
    }

    const sorted = locations
        .map((item) => ({
            location: item.location,
            monthly_cost: Number(item.monthly_cost || 0),
            monthly_kwh: Number(item.monthly_kwh || 0),
            today_kwh: 0
        }))
        .filter(
            (item) => item.monthly_kwh > 0 && !isExcludedReportLocation(item.location)
        )
        .sort((left, right) => right.monthly_kwh - left.monthly_kwh);

    const todayDate = toLocalDateKey(period.now);
    const solarTodayKwh = await loadSolarTodayKwh(todayDate);
    if (loadToken !== reportLoadToken) return;

    const todayResults = await Promise.allSettled(
        sorted.map((item) => api.kpis.costSummary({ location: item.location, date: todayDate }))
    );
    if (loadToken !== reportLoadToken) return;

    sorted.forEach((item, index) => {
        const result = todayResults[index];
        item.today_kwh = result?.status === 'fulfilled' ? Number(result.value?.todayKwh || 0) : 0;
    });

    const evnTodayKwh = sorted.reduce((sum, item) => {
        const name = String(item.location || '').toLowerCase();
        if (!name.includes('evn')) {
            return sum;
        }
        return sum + Number(item.today_kwh || 0);
    }, 0);
    const otherLocation = buildOtherSummaryLocation(sorted, {
        sourceTodayKwh: evnTodayKwh + solarTodayKwh
    });
    const summaryLocations = [...sorted, otherLocation];
    const colorMap = buildLocationColorMap(summaryLocations);
    const visibleLocations = sorted.filter(
        (item) => !isExcludedSummaryLocation(item.location) && !isOtherLocation(item.location)
    );
    const cards = visibleLocations.slice(0, 9).map((item, index) => ({
        ...item,
        color: colorMap[item.location],
        rank: `#${index + 1}`
    }));
    renderSummaryCards(cards);

    const donutItems = [...visibleLocations, otherLocation];
    const sourceTotal = getCombinedSourceTotal(summaryLocations);
    if (!donutItems.length) {
        showReportState(t('No location data available'));
        return;
    }
    renderDonutChart(donutItems, colorMap, {
        value: formatKwh(sourceTotal)
    });

    const topDailyHigh = [...visibleLocations]
        .sort((left, right) => Number(right.today_kwh || 0) - Number(left.today_kwh || 0))
        .slice(0, 4);
    const topDailyLow = [...visibleLocations]
        .sort((left, right) => Number(left.today_kwh || 0) - Number(right.today_kwh || 0))
        .slice(0, 4);

    renderRankChart(
        'popup-electric-report-top-high',
        'popup-electric-report-top-high',
        t('Top 4 Highest'),
        topDailyHigh,
        colorMap,
        'today_kwh'
    );
    renderRankChart(
        'popup-electric-report-top-low',
        'popup-electric-report-top-low',
        t('Top 4 Lowest'),
        topDailyLow,
        colorMap,
        'today_kwh'
    );
}

async function loadSolarTodayKwh(date) {
    try {
        const json = await solarApi.getTodayGeneration(date);
        if (json && json.total !== undefined) {
            return Math.max(0, Number(json.total || 0));
        }

        return 0;
    } catch (error) {
        console.warn('Failed to load solar today kWh for electricity popup', error);
        return 0;
    }
}

function updateClock() {
    setText('popup-electric-report-clock', formatTime());
}

let started = false;
let refreshTimer = null;
let dataTimer = null;
let reportLoadToken = 0;

function handleLanguageChange() {
    if (!started) return;
    loadReport().catch((error) => console.error('Failed to translate electricity report popup', error));
}

function showReportState(message) {
    const cards = document.getElementById('popup-electric-report-cards');
    if (cards) {
        const emptyState = document.createElement('div');
        emptyState.className = 'no-data';
        emptyState.textContent = message;
        cards.replaceChildren(emptyState);
    }

    setChartEmptyState(
        'popup-electric-report-donut',
        document.getElementById('popup-electric-report-donut'),
        message
    );
    setChartEmptyState(
        'popup-electric-report-top-high',
        document.getElementById('popup-electric-report-top-high'),
        message
    );
    setChartEmptyState(
        'popup-electric-report-top-low',
        document.getElementById('popup-electric-report-top-low'),
        message
    );
}

function stop() {
    if (!started) return;

    started = false;
    reportLoadToken += 1;
    window.clearInterval(refreshTimer);
    window.clearInterval(dataTimer);
    refreshTimer = null;
    dataTimer = null;
    window.removeEventListener('app-language-change', handleLanguageChange);
    charts.destroyAll();
}

function start() {
    if (started) return;
    started = true;

    updateClock();
    loadReport().catch((error) => {
        if (!started) return;
        console.error('Failed to load electricity report popup', error);
        showReportState(t('Failed to load report data'));
    });

    refreshTimer = window.setInterval(() => {
        updateClock();
    }, 1000);

    dataTimer = window.setInterval(() => {
        loadReport().catch((error) =>
            console.error('Failed to refresh electricity report popup', error)
        );
    }, REFRESH_INTERVAL_MS);

    window.addEventListener('app-language-change', handleLanguageChange);
    window.addEventListener('pagehide', stop, { once: true });
}

onReady(start);
