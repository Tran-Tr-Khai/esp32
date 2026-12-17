import { buildFiveMinuteChartData } from './solar-series.js';
import { onReady, setText } from '../../core/dom-utils.js';
import { formatEnergy, formatNumber } from '../../core/number-formatters.js';
import { createSolarApiClient } from './solar-api-client.js';
import { createSolarCharts } from './solar-charts.js';

const vietnamDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
const t = (source) => window.AppI18n?.t?.(source) || source;

const ESCO_PRICE_VND_PER_KWH = 1657.5;
const SAVING_PER_KWH = ESCO_PRICE_VND_PER_KWH / 3;

const api = createSolarApiClient();
let charts;

const state = {
    kpiMode: 'day',
    barMode: 'daily'
};

function init() {
    setText('solar-price', ESCO_PRICE_VND_PER_KWH.toLocaleString('en-US'));
    const dateInput = document.getElementById('solar-date');
    const refreshButton = document.getElementById('solar-refresh-btn');

    if (dateInput) {
        dateInput.value = vietnamDate.format();
        dateInput.addEventListener('change', () => {
            if (!dateInput.value) dateInput.value = vietnamDate.format();
            loadAll();
        });
    }

    if (refreshButton) {
        refreshButton.addEventListener('click', () => {
            refreshButton.classList.add('spinning');
            Promise.all([loadAll(), loadProductionChart()]).finally(() => {
                setTimeout(() => refreshButton.classList.remove('spinning'), 600);
            });
        });
    }

    initKPIPeriodButtons();
    initBarControls();
    loadAll();
}

async function loadAll() {
    const date = getSelectedDate();

    try {
        await Promise.all([loadKPI(date), loadPower5MinChart(date)]);
    } catch (error) {
        console.error('[Solar] loadAll error', error);
    }
}

function getSelectedDate() {
    const dateInput = document.getElementById('solar-date');
    return dateInput?.value || vietnamDate.format();
}

function initKPIPeriodButtons() {
    const buttons = {
        day: document.getElementById('kpi-btn-day'),
        month: document.getElementById('kpi-btn-month'),
        year: document.getElementById('kpi-btn-year')
    };

    Object.entries(buttons).forEach(([mode, button]) => {
        if (!button) {
            return;
        }

        button.addEventListener('click', () => {
            if (state.kpiMode === mode) {
                return;
            }

            state.kpiMode = mode;
            Object.values(buttons).forEach((item) => item?.classList.remove('active'));
            button.classList.add('active');
            loadKPI(getSelectedDate());
        });
    });
}

function updateKPIPeriodLabel(date) {
    const el = document.getElementById('kpi-period-label');
    if (!el) {
        return;
    }

    const [year, month] = date.split('-').map(Number);
    const months = [
        'Jan',
        'Feb',
        'Mar',
        'Apr',
        'May',
        'Jun',
        'Jul',
        'Aug',
        'Sep',
        'Oct',
        'Nov',
        'Dec'
    ];

    if (state.kpiMode === 'day') {
        el.textContent = date.split('-').reverse().join('/');
        return;
    }

    if (state.kpiMode === 'month') {
        el.textContent = `${t(months[month - 1])} ${year}`;
        return;
    }

    el.textContent = `${year}`;
}

// Each panel has independent filters. Only its latest request may update the DOM.
const versions = new Map();

async function loadPanel(id, request, render) {
    const version = (versions.get(id) || 0) + 1;
    versions.set(id, version);
    const status = document.getElementById(id + '-status');
    const canvas = document.querySelector('canvas#' + id);
    function show(message) {
        status.hidden = !message;
        status.textContent = message ? t(message) : '';
        if (canvas) canvas.hidden = Boolean(message);
    }

    show('Loading data...');
    try {
        const result = await request();
        if (versions.get(id) !== version) return;
        show('');
        if (!result.success || !render(result)) show('No data available');
    } catch (error) {
        if (versions.get(id) !== version) return;
        show('Unable to load solar data');
        console.error('[Solar]', id, error);
    }
}

function loadKPI(date) {
    const [year, month] = date.split('-').map(Number);
    updateKPIPeriodLabel(date);
    setKPIEmpty();
    const requests = {
        day: () => api.getDailyKpi(date),
        month: () => api.getMonthlyKpi(year, month),
        year: () => api.getYearlyKpi(year)
    };
    return loadPanel('kpi', requests[state.kpiMode], ({ data }) => {
        if (!data) return false;
        renderKPICards(data);
        return true;
    });
}

function renderKPICards(data) {
    const selfKwh = Number(data.self_consumption_kwh) || 0;
    const surplusKwh = Number(data.evn_export_kwh) || 0;
    const totalSolarKwh = selfKwh + surplusKwh;

    setText('kpi-consumed-kwh', formatEnergy(totalSolarKwh));
    setText('kpi-esco-cost', formatNumber(Math.round(totalSolarKwh * ESCO_PRICE_VND_PER_KWH)));
    setText('kpi-saving', formatNumber(Math.round(totalSolarKwh * SAVING_PER_KWH)));
    setText('kpi-ws4-kwh', formatEnergy(selfKwh));
    setText(
        'kpi-ws4-cost-sub',
        `${t('Equivalent to')} ${formatNumber(Math.round(selfKwh * SAVING_PER_KWH))} VND ${t('saved')}`
    );
    setText('kpi-wasted', formatEnergy(surplusKwh));
    setText(
        'kpi-wasted-cost-sub',
        `${t('Equivalent to')} ${formatNumber(Math.round(surplusKwh * SAVING_PER_KWH))} VND ${t('saved')}`
    );

    const wastedCard = document.querySelector('.solar-kpi-wasted');
    if (wastedCard) {
        wastedCard.classList.toggle('kpi-wasted-alert', surplusKwh > 50);
    }
}

function setKPIEmpty() {
    document.querySelector('.solar-kpi-wasted')?.classList.remove('kpi-wasted-alert');
    setText('kpi-consumed-kwh', '--');
    setText('kpi-esco-cost', '--');
    setText('kpi-saving', '--');
    setText('kpi-ws4-kwh', '--');
    setText('kpi-ws4-cost-sub', `${t('Equivalent to')} -- VND ${t('saved')}`);
    setText('kpi-wasted', '--');
    setText('kpi-wasted-cost-sub', `${t('Equivalent to')} -- VND ${t('saved')}`);
}

function initBarControls() {
    const [currentYear, currentMonth] = vietnamDate.format().split('-').map(Number);

    const yearOptions = [];
    for (let year = currentYear + 1; year >= currentYear - 4; year -= 1) {
        yearOptions.push(
            `<option value="${year}"${year === currentYear ? ' selected' : ''}>${year}</option>`
        );
    }

    const yearSelect = document.getElementById('bar-year');
    const monthSelect = document.getElementById('bar-month');
    const dailyButton = document.getElementById('bar-btn-daily');
    const monthlyButton = document.getElementById('bar-btn-monthly');

    if (yearSelect) {
        yearSelect.innerHTML = yearOptions.join('');
    }

    if (monthSelect) {
        monthSelect.value = String(currentMonth);
    }

    state.month = currentMonth;
    state.year = currentYear;

    dailyButton?.addEventListener('click', () => setBarMode('daily'));
    monthlyButton?.addEventListener('click', () => setBarMode('monthly'));

    monthSelect?.addEventListener('change', () => {
        state.month = Number(monthSelect.value);
        loadProductionChart();
    });

    yearSelect?.addEventListener('change', () => {
        state.year = Number(yearSelect.value);
        loadProductionChart();
    });

    loadProductionChart();
}

function setBarMode(mode) {
    if (state.barMode === mode) return;
    state.barMode = mode;
    document.getElementById('bar-btn-daily').classList.toggle('active', mode === 'daily');
    document.getElementById('bar-btn-monthly').classList.toggle('active', mode === 'monthly');
    document.getElementById('bar-filter-daily-wrap').hidden = mode === 'monthly';
    loadProductionChart();
}

function loadProductionChart() {
    const { barMode: mode, year, month } = state;
    return loadPanel('solar-bar-chart', () => api.getProductionChart({ mode, year, month }), data => {
        if (![...data.solarUsed, ...data.surplus].some(Number.isFinite)) return false;
        getCharts().renderProduction(data);
        return true;
    });
}

function loadPower5MinChart(date) {
    return loadPanel('solar-power-5min-chart', () => api.getPowerChart(date), data => {
        const series = buildFiveMinuteChartData(data);
        if (![...series.total, ...series.solar, ...series.evn].some(Number.isFinite)) return false;
        getCharts().renderPower5Min(series);
        return true;
    });
}

function getCharts() {
    if (!charts) {
        charts = createSolarCharts();
    }

    return charts;
}

window.addEventListener('app-language-change', () => {
    const date = getSelectedDate();
    loadKPI(date);
});

onReady(() => {
    init();
});
