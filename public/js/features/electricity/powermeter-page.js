import { createElectricityApiClient } from './api-client.js';
import { createSolarApiClient } from '../solar/solar-api-client.js';
import { createPoller } from '../../core/poller.js';
import { onReady } from '../../core/dom-utils.js';
import {
    EVN_BUTTON_CONFIG,
    GRAFANA_CONFIG,
    parsePowerMeterMessage,
    POWER_METERS,
    SOLAR_BUTTON_CONFIG
} from './powermeter-config.js';
import {
    renderEvnButton,
    renderPowerSensors,
    renderSolarButton
} from './powermeter-diagram.js';
import { createWebSocketClient } from '../../core/websocket-client.js';
import { setupDiagramViewport } from '../../core/diagram-viewport.js';

const AUXILIARY_REFRESH_MS = 4_790;
const api = createElectricityApiClient();
const solarApi = createSolarApiClient();

function initTrendDashboard() {
    const chartWrapper = document.getElementById('power-timeseries-chart-wrapper');
    const Dashboard = window.UniversalDashboard;
    if (!chartWrapper || !Dashboard) return;

    const dashboard = new Dashboard({
        chartId: 'power-timeseries-chart',
        api: {
            locations: () => api.meters.locations(),
            params: ({ location } = {}) => api.meters.parameters(location),
            history: (params) => api.meters.history(params),
            devices: ({ location } = {}) => api.meters.list(location)
        },
        selectors: {
            locationSelect: 'pm-loc',
            deviceSelect: 'pm-id',
            fromInput: 'pm-from',
            toInput: 'pm-to',
            exceptInput: 'pm-except',
            exceptList: 'pm-except-list',
            paramsMenu: 'menuParams',
            paramsToggle: 'btnParamsToggle',
            updateBtn: 'btn-update'
        },
        queryParams: {
            location: 'location',
            id: 'pm_id',
            param: 'param',
            from: 'from',
            to: 'to',
            granularity: 'granularity'
        },
        defaults: {
            location: 'Workshop 2',
            id: 'PM0001',
            param: 'power_total'
        },
        hooks: {
            isDeviceRequired: (location) => location && !location.includes('EVN')
        }
    });
    void dashboard.init();
    window.addEventListener('app-language-change', () => {
        void dashboard.updateChart();
    });
    return dashboard;
}

function createGrafanaUrl(serverId) {
    const params = new URLSearchParams({
        orgId: '1',
        'var-serverId': serverId,
        'var-category': 'Current',
        'var-phase': 'Average',
        theme: 'light',
        kiosk: '',
        refresh: GRAFANA_CONFIG.refresh,
        from: 'now/M',
        to: 'now/M+1M'
    });
    return `${GRAFANA_CONFIG.basePath}/d/${GRAFANA_CONFIG.dashboardUid}/${GRAFANA_CONFIG.dashboardSlug}?${params}`;
}

function bindGrafanaModal() {
    const modal = document.getElementById('grafana-modal');
    const iframe = document.getElementById('grafana-iframe');
    const closeButton = document.getElementById('grafana-close');
    const backdrop = document.getElementById('grafana-backdrop');
    if (!modal || !iframe) return { close() {}, destroy() {}, open() {} };

    let closeTimer = null;
    const close = () => {
        modal.classList.remove('active');
        window.clearTimeout(closeTimer);
        closeTimer = window.setTimeout(() => {
            iframe.src = 'about:blank';
            modal.style.display = 'none';
            document.body.style.overflow = '';
        }, 300);
    };
    const open = (serverId) => {
        iframe.src = createGrafanaUrl(serverId);
        modal.style.display = 'flex';
        const nextFrame =
            window.requestAnimationFrame || ((callback) => window.setTimeout(callback, 0));
        nextFrame(() => modal.classList.add('active'));
        document.body.style.overflow = 'hidden';
    };
    const onKeyDown = (event) => {
        if (event.key === 'Escape') close();
    };

    closeButton?.addEventListener('click', close);
    backdrop?.addEventListener('click', close);
    document.addEventListener('keydown', onKeyDown);

    return {
        close,
        open,
        destroy() {
            window.clearTimeout(closeTimer);
            closeButton?.removeEventListener('click', close);
            backdrop?.removeEventListener('click', close);
            document.removeEventListener('keydown', onKeyDown);
            close();
        }
    };
}

function formatValue(value, decimals, compact = true) {
    const number = Number(value);
    if (!Number.isFinite(number)) return String(value ?? '--');
    if (compact && Math.abs(number) >= 1_000) {
        return `${(number / 1_000).toFixed(2)}k`;
    }
    return number.toLocaleString('en-US', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals
    });
}

function createPowerMeterMonitor({ documentRef = document, windowRef = window } = {}) {
    let destroyed = false;
    let started = false;
    let wsClient = null;
    const poller = createPoller(fetchAuxiliaryData, {
        intervalMs: AUXILIARY_REFRESH_MS,
        onError: (error) => console.error('[Electricity] auxiliary data error', error)
    });
    const onVisibilityChange = () => {
        if (destroyed || documentRef.hidden) {
            poller.stop();
            return;
        }
        poller.start();
        void fetchAuxiliaryData();
    };

    function updateText(id, value, unit = '', decimals = 1, fullValue = false) {
        const element = documentRef.getElementById(id);
        if (!element) return;

        const missing = value == null || (typeof value === 'string' && value.trim() === '');
        const numeric = missing ? Number.NaN : Number(value);
        const text = missing
            ? `—${unit}`
            : Number.isFinite(numeric)
            ? `${formatValue(numeric, decimals, !fullValue)}${unit}`
            : String(value);

        element.dataset.stale = String(missing);
        if (missing) {
            element.classList.add('data-stale');
            element.setAttribute('title', 'No current reading available');
        } else {
            element.classList.remove('data-stale');
            element.removeAttribute('title');
        }
        if (element.textContent !== text) {
            element.textContent = text;
            element.classList.remove('updated');
            element.classList.add('updated');
        }
    }

    function markStale(ids) {
        ids.forEach((id) => {
            const element = documentRef.getElementById(id);
            if (!element) return;
            element.dataset.stale = 'true';
            element.classList.add('data-stale');
            element.setAttribute('title', 'Showing the last reading; source update failed');
        });
    }

    function updateStatusIndicator(key, isOnline) {
        const circle = documentRef.getElementById(`status-${key}`);
        if (!circle) return;

        const color = isOnline ? '#4caf50' : '#f44336';
        if (circle.getAttribute('fill') === color) return;
        circle.setAttribute('fill', color);
        circle.classList.remove('status-pulse');
        circle.classList.add('status-pulse');
        windowRef.setTimeout(() => circle.classList.remove('status-pulse'), 500);
    }

    function applySnapshot(payload = {}) {
        const states = payload.powermeter_states || {};
        const statuses = payload.device_statuses || {};

        Object.entries(POWER_METERS).forEach(([key, config]) => {
            const raw = states[config.serverId];
            if (raw) {
                updateText(`val-${key}-kw`, raw.power_total);
                updateText(`val-${key}-v`, raw.voltage_LL_avg);
                updateText(`val-${key}-a`, raw.current_avg);
                updateText(`val-${key}-cos`, raw.power_factor, '', 2);
                updateText(
                    `val-${key}-kwh`,
                    raw.energy_kWh == null
                        ? raw.energy_kWh
                        : Number.isFinite(Number(raw.energy_kWh))
                          ? Number(raw.energy_kWh) / 1000
                          : raw.energy_kWh,
                    '',
                    3,
                    true
                );
            }

            const status = statuses[config.serverId];
            if (status) {
                updateStatusIndicator(key, status.is_online);
            } else if (raw?.status) {
                updateStatusIndicator(key, raw.status === 'connected');
            }
        });

        if (payload.evn_energy) {
            updateText('evn-energy-total', payload.evn_energy.energy_total, '', 0, true);
            updateText('evn-energy-normal', payload.evn_energy.energy_normal, '', 0, true);
            updateText('evn-energy-rush', payload.evn_energy.energy_rush, '', 0, true);
            updateText('evn-energy-off', payload.evn_energy.energy_off, '', 0, true);
        }

        if (payload.current_time) {
            const clock = documentRef.getElementById('current-datetime');
            if (clock) clock.textContent = new Date(payload.current_time).toLocaleString('vi-VN');
        }
    }

    async function fetchAuxiliaryData() {
        const results = await Promise.allSettled([
            api.evn.latestEnergy(),
            solarApi.getLatestSolarPower()
        ]);

        if (destroyed) return;
        const evnResult = results[0];
        const solarResult = results[1];

        if (evnResult.status === 'fulfilled' && evnResult.value) {
            applySnapshot({ evn_energy: evnResult.value });
        } else if (evnResult.status === 'fulfilled') {
            ['total', 'normal', 'rush', 'off'].forEach((key) => {
                updateText(`evn-energy-${key}`, null, '', 0, true);
            });
        } else {
            markStale([
                'evn-energy-total',
                'evn-energy-normal',
                'evn-energy-rush',
                'evn-energy-off'
            ]);
        }
        if (solarResult.status === 'fulfilled' && solarResult.value?.success && solarResult.value?.data) {
            const data = solarResult.value.data;
            updateText('solar-power-total', data.total, ' kW', 1, true);
            updateText('solar-power-solar', data.solar, ' kW', 1, true);
            updateText('solar-power-evn', data.evn, ' kW', 1, true);
        } else if (solarResult.status === 'fulfilled') {
            updateText('solar-power-total', null, ' kW');
            updateText('solar-power-solar', null, ' kW');
            updateText('solar-power-evn', null, ' kW');
        } else {
            markStale(['solar-power-total', 'solar-power-solar', 'solar-power-evn']);
        }
    }

    function start() {
        if (destroyed || started) return;
        started = true;
        documentRef.addEventListener('visibilitychange', onVisibilityChange);
        poller.start();
        wsClient = createWebSocketClient({
            path: '/ws/power-status',
            windowRef,
            parseMessage: parsePowerMeterMessage,
            onMessage: applySnapshot,
            onError: (error) => console.warn('[Electricity] WebSocket error', error),
            onOpen: () => console.debug('[Electricity] WebSocket connected'),
            onClose: () =>
                Object.keys(POWER_METERS).forEach((key) => updateStatusIndicator(key, false))
        });
        wsClient.start();
    }

    function stop() {
        if (destroyed) return;

        destroyed = true;
        started = false;
        poller.stop();
        wsClient?.stop();
        wsClient = null;
        documentRef.removeEventListener('visibilitychange', onVisibilityChange);
    }

    return { applySnapshot, start, stop };
}

function start() {
    initTrendDashboard();
    let modal = null;
    let monitor = null;
    let cleanupDiagramViewport = () => {};
    let active = false;

    renderPowerSensors({
        sensors: POWER_METERS,
        onMeterClick: ({ data }) => modal?.open(data.serverId)
    });
    const openEvnDashboard = () => {
        window.location.href = `/electricity/kpi?location=${encodeURIComponent('EVN (Electricity Company)')}`;
    };
    const openSolarDashboard = () => {
        window.location.href = '/solar';
    };
    const renderDashboardButtons = () => {
        renderEvnButton({ config: EVN_BUTTON_CONFIG, onClick: openEvnDashboard });
        renderSolarButton({ config: SOLAR_BUTTON_CONFIG, onClick: openSolarDashboard });
    };
    renderDashboardButtons();

    const activate = () => {
        if (active) return;
        active = true;
        cleanupDiagramViewport = setupDiagramViewport({
            wrapper: document.getElementById('diagram-wrapper'),
            content: document.getElementById('power-diagram-svg'),
            scrollbar: document.getElementById('diagram-bottom-scrollbar'),
            spacer: document.getElementById('diagram-bottom-scrollbar-spacer'),
            minWidth: 1200,
            resizeContentOnSidebarToggle: true
        });
        modal = bindGrafanaModal();
        monitor = createPowerMeterMonitor();
        monitor.start();
        window.powerMeterMonitor = monitor;
    };

    const deactivate = () => {
        if (!active) return;
        active = false;
        cleanupDiagramViewport();
        cleanupDiagramViewport = () => {};
        monitor.stop();
        monitor = null;
        window.powerMeterMonitor = null;
        modal.destroy();
        modal = null;
    };
    window.addEventListener('pagehide', deactivate);
    window.addEventListener('pageshow', (event) => {
        if (event.persisted) activate();
    });
    activate();

    window.setEvnButtonPosition = (top, left) => {
        EVN_BUTTON_CONFIG.position = [Number(top), Number(left)];
        renderDashboardButtons();
    };
    window.setEvnButtonLabel = (label) => {
        EVN_BUTTON_CONFIG.label = String(label);
        renderDashboardButtons();
    };
}

onReady(start);
