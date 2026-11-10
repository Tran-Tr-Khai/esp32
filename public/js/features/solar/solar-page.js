import { onReady, setText } from '../../core/dom-utils.js';
import { toLocalDateKey } from '../../core/date-formatters.js';
import { formatEnergy, formatNumber } from '../../core/number-formatters.js';
import { createSolarApiClient } from './solar-api-client.js';
import { createSolarCharts } from './solar-charts.js';

const t = (source) => window.AppI18n?.t?.(source) || source;

const ESCO_PRICE_VND_PER_KWH = 1657.5;
const SAVING_PER_KWH = ESCO_PRICE_VND_PER_KWH / 3;

const api = createSolarApiClient();
let charts;

const state = {
    kpiMode: 'day',
    barMode: 'daily',
    month: new Date().getMonth() + 1,
    year: new Date().getFullYear()
};

function init() {
    const dateInput = document.getElementById('solar-date');
    const refreshButton = document.getElementById('solar-refresh-btn');

    if (dateInput) {
        dateInput.value = toLocalDateKey();
        dateInput.addEventListener('change', () => loadAll());
    }

    if (refreshButton) {
        refreshButton.addEventListener('click', () => {
            refreshButton.classList.add('spinning');
            loadAll().finally(() => {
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
    return dateInput?.value || toLocalDateKey();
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
        el.textContent = date;
        return;
    }

    if (state.kpiMode === 'month') {
        el.textContent = `${t(months[month - 1])} ${year}`;
        return;
    }

    el.textContent = `${year}`;
}

async function loadKPI(date) {
    const [year, month] = date.split('-').map(Number);
    updateKPIPeriodLabel(date);

    if (state.kpiMode === 'month') {
        await loadMonthlyKPI(year, month);
        return;
    }

    if (state.kpiMode === 'year') {
        await loadYearlyKPI(year);
        return;
    }

    await loadDailyKPI(date);
}

async function loadDailyKPI(date) {
    try {
        const json = await api.getDailyKpi(date);
        if (!json.success || !json.data) {
            setKPIEmpty();
            return;
        }

        renderKPICards(json.data);
    } catch (error) {
        console.error('[Solar] loadDailyKPI error', error);
        setKPIEmpty();
    }
}

async function loadMonthlyKPI(year, month) {
    try {
        const json = await api.getMonthlyKpi(year, month);
        if (!json.success || !json.data) {
            setKPIEmpty();
            return;
        }

        renderKPICards(json.data);
    } catch (error) {
        console.error('[Solar] loadMonthlyKPI error', error);
        setKPIEmpty();
    }
}

async function loadYearlyKPI(year) {
    try {
        const json = await api.getYearlyKpi(year);
        if (!json.success || !json.data) {
            setKPIEmpty();
            return;
        }

        renderKPICards(json.data);
    } catch (error) {
        console.error('[Solar] loadYearlyKPI error', error);
        setKPIEmpty();
    }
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
    setText('kpi-consumed-kwh', '--');
    setText('kpi-esco-cost', '--');
    setText('kpi-saving', '--');
    setText('kpi-ws4-kwh', '--');
    setText('kpi-ws4-cost-sub', `${t('Equivalent to')} -- VND ${t('saved')}`);
    setText('kpi-wasted', '--');
    setText('kpi-wasted-cost-sub', `${t('Equivalent to')} -- VND ${t('saved')}`);
}

function initBarControls() {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1;

    const yearOptions = [];
    for (let year = currentYear + 1; year >= currentYear - 4; year -= 1) {
        yearOptions.push(
            `<option value="${year}"${year === currentYear ? ' selected' : ''}>${year}</option>`
        );
    }

    const dailyYearSelect = document.getElementById('bar-year');
    const monthlyYearSelect = document.getElementById('bar-year-monthly');
    const monthSelect = document.getElementById('bar-month');
    const dailyButton = document.getElementById('bar-btn-daily');
    const monthlyButton = document.getElementById('bar-btn-monthly');

    if (dailyYearSelect) {
        dailyYearSelect.innerHTML = yearOptions.join('');
    }

    if (monthlyYearSelect) {
        monthlyYearSelect.innerHTML = yearOptions.join('');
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

    dailyYearSelect?.addEventListener('change', () => {
        state.year = Number(dailyYearSelect.value);
        loadProductionChart();
    });

    monthlyYearSelect?.addEventListener('change', () => {
        state.year = Number(monthlyYearSelect.value);
        loadProductionChart();
    });

    loadProductionChart();
}

function setBarMode(mode) {
    state.barMode = mode;

    const monthSelect = document.getElementById('bar-month');
    const dailyYearSelect = document.getElementById('bar-year');
    const monthlyYearSelect = document.getElementById('bar-year-monthly');
    const dailyWrap = document.getElementById('bar-filter-daily-wrap');
    const monthlyWrap = document.getElementById('bar-filter-monthly-wrap');

    if (mode === 'monthly') {
        state.year = Number(monthlyYearSelect?.value || state.year);
    } else {
        state.month = Number(monthSelect?.value || state.month);
        state.year = Number(dailyYearSelect?.value || state.year);
    }

    document.getElementById('bar-btn-daily')?.classList.toggle('active', mode === 'daily');
    document.getElementById('bar-btn-monthly')?.classList.toggle('active', mode === 'monthly');

    if (dailyWrap) {
        dailyWrap.style.display = mode === 'daily' ? '' : 'none';
    }

    if (monthlyWrap) {
        monthlyWrap.style.display = mode === 'monthly' ? '' : 'none';
    }

    loadProductionChart();
}

async function loadProductionChart() {
    try {
        const json = await api.getProductionChart({
            mode: state.barMode,
            year: state.year,
            month: state.month
        });

        if (!json.success) {
            return;
        }

        getCharts().renderProduction(json);
    } catch (error) {
        console.error('[Solar] loadProductionChart error', error);
    }
}

async function loadPower5MinChart(date) {
    try {
        const json = await api.getPowerChart(date);

        if (!json.success) {
            getCharts().renderPower5Min(buildEmptyFiveMinuteChartData());
            return;
        }

        getCharts().renderPower5Min(buildFiveMinuteChartData(json));
    } catch (error) {
        console.error('[Solar] loadPower5MinChart error', error);
        getCharts().renderPower5Min(buildEmptyFiveMinuteChartData());
    }
}

function buildEmptyFiveMinuteChartData() {
    return {
        labels: buildFiveMinuteLabels(),
        total: Array.from({ length: 288 }, () => null),
        solar: Array.from({ length: 288 }, () => null),
        evn: Array.from({ length: 288 }, () => null)
    };
}

function buildFiveMinuteChartData(json) {
    const labels = buildFiveMinuteLabels();
    const indexByLabel = new Map(labels.map((label, index) => [label, index]));
    const total = Array.from({ length: labels.length }, () => null);
    const solar = Array.from({ length: labels.length }, () => null);
    const evn = Array.from({ length: labels.length }, () => null);

    (json.labels || []).forEach((label, index) => {
        const normalizedLabel = normalizeTimeLabel(label);
        const targetIndex = indexByLabel.get(normalizedLabel);

        if (targetIndex === undefined) {
            return;
        }

        const totalValue = Number(json.total?.[index]);
        const solarValue = Number(json.solar?.[index]);
        const evnValue = Number(json.evn?.[index]);

        total[targetIndex] = Number.isFinite(totalValue) ? totalValue : null;
        solar[targetIndex] = Number.isFinite(solarValue) ? solarValue : null;
        evn[targetIndex] = Number.isFinite(evnValue) ? evnValue : null;
    });

    return { labels, total, solar, evn };
}

function buildFiveMinuteLabels() {
    const labels = [];

    for (let hour = 0; hour < 24; hour += 1) {
        for (let minute = 0; minute < 60; minute += 5) {
            labels.push(`${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`);
        }
    }

    return labels;
}

function normalizeTimeLabel(label) {
    const text = String(label || '').trim();
    const match = text.match(/^(\d{2}):(\d{2})/);

    if (match) {
        return `${match[1]}:${match[2]}`;
    }

    const date = new Date(text);
    if (!Number.isNaN(date.getTime())) {
        return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
    }

    return text;
}

function getCharts() {
    if (!charts) {
        charts = createSolarCharts();
    }

    return charts;
}

window.addEventListener('app-language-change', () => {
    const date = getSelectedDate();
    updateKPIPeriodLabel(date);
    loadKPI(date);
});

onReady(() => {
    init();
});
