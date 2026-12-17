import { createWebSocketClient } from '/js/core/websocket-client.js';
import { WORKSHOP_LAYOUT } from './workshop-layout.js';
import { weavingApi } from './weaving-api.js';
import { bindWeavingMachineDashboard } from './weaving-dashboard.js';
import { bindWeavingPerformanceReport } from './weaving-report.js';

// Keep modals outside the app's overflow-hidden main panel so they can cover the viewport.
['machineDashboardModal', 'performanceDetailModal'].forEach((modalId) => {
    const modalElement = document.getElementById(modalId);
    if (modalElement && modalElement.parentElement !== document.body) {
        document.body.appendChild(modalElement);
    }
});

const t = (source) => window.AppI18n?.t?.(source) || source;

function generateMachines() {
    const machines = [];

    WORKSHOP_LAYOUT.forEach((row, index) => {
        let line = index + 1;
        for (const id of row) {
            machines.push({
                id,
                sensor_id: "####",
                machine_id: id,
                line,
                status: "disconnected"
            });
        }
    });

    return machines;
}

const pageDataElement = document.getElementById('machine-weaving-data');
const pageData = pageDataElement?.dataset || {};
const initialMachines = JSON.parse(pageData.machines || '[]');
let machines = initialMachines.length ? initialMachines : generateMachines();
let time_server = pageData.timeServer || null;
let last_overview_data = [];
let overviewDataStatus = 'loading';
let appliedOverviewFilters = { fromDate: '', toDate: '', excludeDateString: '' };
let overviewRequestVersion = 0;
const machineDashboardModalElement = document.getElementById('machineDashboardModal');
const performanceModalElement = document.getElementById('performanceDetailModal');
let syncingMachineModalFromHistory = false;
let refreshPerformanceReport = () => {};
let machineDashboard = { getMachineId: () => '', refreshMonthly: () => {} };

function normalizeMachineId(value) {
    const machineId = String(value ?? '').trim();
    return /^\d+$/.test(machineId) ? String(Number(machineId)) : '';
}

function getMachineIdFromUrl() {
    return normalizeMachineId(new URL(window.location.href).searchParams.get('machine'));
}

function updateMachineUrl(machineId, replace = false) {
    const url = new URL(window.location.href);
    if (machineId) {
        url.searchParams.set('machine', machineId);
    } else {
        url.searchParams.delete('machine');
    }

    const state = { ...(window.history.state || {}) };
    if (machineId && !replace) {
        state.machineModalEntry = true;
        state.machineModalId = machineId;
    } else {
        delete state.machineModalEntry;
        delete state.machineModalId;
    }

    const method = replace ? 'replaceState' : 'pushState';
    window.history[method](state, '', `${url.pathname}${url.search}${url.hash}`);
}

function openMachineDashboard(machineId, updateUrl = false) {
    const normalizedId = normalizeMachineId(machineId);
    if (!normalizedId) return;

    if (updateUrl && getMachineIdFromUrl() !== normalizedId) {
        updateMachineUrl(normalizedId);
    }

    machineDashboardModalElement.setAttribute('data-id', normalizedId);
    bootstrap.Modal.getOrCreateInstance(machineDashboardModalElement).show();
}

function syncMachineModalWithUrl() {
    const machineId = getMachineIdFromUrl();
    const machineExists = machineId && machines.some(
        (machine) => normalizeMachineId(machine.machine_id) === machineId
    );

    syncingMachineModalFromHistory = true;
    if (machineExists) {
        openMachineDashboard(machineId);
    } else {
        if (new URL(window.location.href).searchParams.has('machine')) {
            updateMachineUrl('', true);
        }
        bootstrap.Modal.getInstance(machineDashboardModalElement)?.hide();
    }
    syncingMachineModalFromHistory = false;
}

machineDashboardModalElement.addEventListener('hide.bs.modal', () => {
    if (syncingMachineModalFromHistory || !getMachineIdFromUrl()) return;

    const currentId = getMachineIdFromUrl();
    if (
        window.history.state?.machineModalEntry &&
        String(window.history.state.machineModalId) === currentId
    ) {
        window.history.back();
        return;
    }

    updateMachineUrl('', true);
});

window.addEventListener('popstate', syncMachineModalWithUrl);

function parseUtcTimestamp(value) {
    if (!value) return null;

    const text = String(value).trim().replace(' ', 'T');
    const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text);
    const parsed = new Date(hasTimezone ? text : `${text}Z`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function getStatusDisplay(status, update_time) {
    if (!time_server || !update_time) return 'status-disconnected';

    const now = parseUtcTimestamp(time_server);
    const updated = parseUtcTimestamp(update_time);
    if (!now || !updated) return 'status-disconnected';

    const diffSeconds = (now - updated) / 1000;
    const disconnectedThreshold = 300;

    if (diffSeconds > disconnectedThreshold) {
        return 'status-disconnected';
    }
    return `status-${status}`;
}

function showOverviewInfo(running_count, stopped_count, changeover_count) {
    let runningElement = document.getElementById("running-count");
    let stoppedElement = document.getElementById("stopped-count");
    let changeoverElement = document.getElementById("changeover-count");
    let disconnectedElement = document.getElementById("disconnected-count");

    if(runningElement) {
        runningElement.innerHTML = running_count.toString();
    }
    if(stoppedElement) {
        stoppedElement.innerHTML = stopped_count.toString();
    }
    if(changeoverElement) {
        changeoverElement.innerHTML = changeover_count.toString();
    }
    if(disconnectedElement) {
        let disconnected_count = machines.length - (running_count + stopped_count + changeover_count);
        disconnectedElement.innerHTML = disconnected_count.toString();
    }

    // Cập nhật % máy đang chạy và dừng trong Running Performance panel
    const total_machines = 252; // Số máy đã setup IoT và có tiêu chuẩn
    const running_percent = ((running_count / total_machines) * 100).toFixed(1);
    const stopped_percent = ((stopped_count / total_machines) * 100).toFixed(1);
    const changeover_percent = ((changeover_count / total_machines) * 100).toFixed(1);

    let runningPercentElement = document.getElementById('machines-running-percent');
    let stoppedPercentElement = document.getElementById('machines-stopped-percent');
    let changeoverPercentElement = document.getElementById('machines-changeover-percent');

    if(runningPercentElement) {
        runningPercentElement.innerHTML = `${running_percent}%<br>(${running_count}/252)`;
    }
    if(stoppedPercentElement) {
        stoppedPercentElement.innerHTML = `${stopped_percent}% (${stopped_count}/252)`;
    }
    if(changeoverPercentElement) {
        changeoverPercentElement.innerHTML = `${changeover_percent}% (${changeover_count}/252)`;
    }
}

function updateRealtimeOverview() {
    let running_count = 0;
    let stopped_count = 0;
    let changeover_count = 0;

    machines.forEach(machine => {
        if (Number(machine.machine_id) > 252) return;

        switch (getStatusDisplay(machine.status, machine.update_time)) {
            case 'status-running':
                running_count++;
                break;
            case 'status-stopped':
                stopped_count++;
                break;
            case 'status-changeover':
                changeover_count++;
                break;
        }
    });

    showOverviewInfo(running_count, stopped_count, changeover_count);
}

const grid = document.getElementById('machineGrid');
let current_filter = 'all';

function renderMachines(filter = 'all') {
    grid.innerHTML = '';

    const filtered = machines.filter(machine => {
        if (filter === 'all') return true;
        const displayStatus = getStatusDisplay(machine.status, machine.update_time);
        if (filter === 'disconnected') return displayStatus === 'status-disconnected';
        return machine.status === filter && displayStatus !== 'status-disconnected';
    });

    function getLineGroup(line) {
        const label = String(line ?? '').trim();
        const match = label.match(/(\d+)$/);
        const lineNumber = match ? Number(match[1]) : null;

        return {
            key: Number.isFinite(lineNumber)
                ? `line-${lineNumber}`
                : label.toLowerCase() || 'unassigned',
            title: Number.isFinite(lineNumber)
                ? `${t('Line')} ${lineNumber}`
                : `${t('Line')} ${label || t('Unassigned')}`,
            order: Number.isFinite(lineNumber) ? lineNumber : Number.MAX_SAFE_INTEGER
        };
    }

    // Keep each physical line in its own row.
    const linesMap = new Map();
    filtered.forEach(machine => {
        const group = getLineGroup(machine.line);
        if (!linesMap.has(group.key)) {
            linesMap.set(group.key, { title: group.title, order: group.order, machines: [] });
        }
        linesMap.get(group.key).machines.push(machine);
    });

    [...linesMap.values()]
        .sort((left, right) => left.order - right.order)
        .forEach(({ title, machines: lineMachines }) => {
            const lineHeader = document.createElement('div');
            lineHeader.className = 'fw-bold mt-3 mb-2 machine-line-title';
            lineHeader.textContent = title;
            grid.appendChild(lineHeader);

            lineMachines.sort((left, right) => {
                const leftId = Number(left.machine_id);
                const rightId = Number(right.machine_id);
                return (Number.isFinite(leftId) ? leftId : 0) - (Number.isFinite(rightId) ? rightId : 0);
            });

            const lineRow = document.createElement('div');
            lineRow.className = 'd-flex flex-wrap gap-2';

            lineMachines.forEach(machine => {
                const statusClass = getStatusDisplay(machine.status, machine.update_time);
                const statusName = String(machine.status || '')
                    .replace(/^./, (character) => character.toUpperCase());

                const col = document.createElement('div');
                col.className = 'machine-grid-cell';

                col.innerHTML = `
                    <div class="machine-card machine-card-compact d-flex flex-column align-items-center justify-content-center border rounded"
                         title="${t('Machine ID')} #${machine.machine_id} - ${t(statusName)}"
                         data-id="${machine.machine_id}">
                        <div class="fw-bold small">#${machine.machine_id}</div>
                        <div class="status-indicator ${statusClass}"></div>
                    </div>
                `;

                col.querySelector('.machine-card').addEventListener('click', () => {
                    openMachineDashboard(machine.machine_id, true);
                });

                lineRow.appendChild(col);
            });

            grid.appendChild(lineRow);
        });
}

function refreshMachineTooltips() {
    if (!window.bootstrap?.Tooltip) return;

    document.querySelectorAll('[data-bs-toggle="tooltip"]').forEach((element) => {
        const tooltip = bootstrap.Tooltip.getInstance(element);
        tooltip?.dispose();
        new bootstrap.Tooltip(element);
    });
}

window.addEventListener('app-language-change', () => {
    renderMachines(current_filter);
    refreshMachineTooltips();

    const dashboardModal = document.getElementById('machineDashboardModal');
    if (dashboardModal?.classList.contains('show')) {
        const machineId = machineDashboard.getMachineId();
        if (machineId) machineDashboard.refreshMonthly(machineId);
    }
});

function handleRealtimeMessage(data) {
    const payload = data?.payload ?? data;
    const rawStates = payload?.machine_states;
    if (!rawStates) return;
    const machine_states = Array.isArray(rawStates)
        ? rawStates
        : Object.entries(rawStates).map(([sensor_id, state]) => ({
            ...state,
            sensor_id: state?.sensor_id ?? sensor_id
        }));
    time_server = payload.time_server || payload.current_time || time_server;
    let shouldRender = false;
    for (const state of machine_states) {
        if (!state) continue;
        const index = machines.findIndex((item) =>
            String(item.machine_id) === String(state.machine_id) ||
            String(item.sensor_id) === String(state.sensor_id)
        );
        if (index !== -1) {
            const previous = machines[index];
            const previousDisplayStatus = getStatusDisplay(previous.status, previous.update_time);
            machines[index] = { ...previous, ...state };
            const next = machines[index];
            if (previousDisplayStatus !== getStatusDisplay(next.status, next.update_time)) {
                shouldRender = true;
            }
        }
    }
    if (shouldRender) renderMachines(current_filter);
    updateRealtimeOverview();
}

const realtime = createWebSocketClient({
    path: '/ws/machine-status',
    onMessage: handleRealtimeMessage,
    onMessageError: (error) => console.error('Invalid machine status message', error),
    onError: (error) => console.error('Machine WebSocket error', error)
});
realtime.start();

function loadOverView(filters = appliedOverviewFilters) {
    const requestVersion = ++overviewRequestVersion;
    overviewDataStatus = 'loading';
    refreshPerformanceReport();
    const requestData = {};
    const { fromDate, toDate, excludeDateString } = filters;

    if (fromDate && toDate) {
        requestData.from_date = fromDate;
        requestData.to_date = toDate;
    }
    if (excludeDateString) {
        requestData.exclude_date = excludeDateString.split(',').map((date) => date.trim()).filter(Boolean);
    }

    weavingApi.getWorkshopPerformance(requestData)
        .done(function (response) {
            if (requestVersion !== overviewRequestVersion) return;
            last_overview_data = Array.isArray(response.data) ? response.data : [];
            overviewDataStatus = 'ready';
            const averageRunningPercent = last_overview_data.length
                ? last_overview_data.reduce((total, day) => total + Number(day.percent_running || 0), 0)
                    / last_overview_data.length
                : 0;
            const totalPercent = document.getElementById('total-percent');
            if (totalPercent) totalPercent.textContent = `${Math.round(averageRunningPercent)}%`;
            refreshPerformanceReport();
        })
        .fail(function (_xhr, status, error) {
            if (requestVersion !== overviewRequestVersion || status === 'abort') return;
            last_overview_data = [];
            overviewDataStatus = 'error';
            const totalPercent = document.getElementById('total-percent');
            if (totalPercent) totalPercent.textContent = t('Data unavailable');
            refreshPerformanceReport();
            console.error('Failed to load weaving performance data.', error);
        });
}

function getDateInputKey(value) {
    const match = String(value || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!match) return null;

    const [, dayText, monthText, yearText] = match;
    const day = Number(dayText);
    const month = Number(monthText);
    const year = Number(yearText);
    const date = new Date(year, month - 1, day);
    if (
        date.getFullYear() !== year ||
        date.getMonth() !== month - 1 ||
        date.getDate() !== day
    ) return null;

    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function isValidDateRange(fromDate, toDate) {
    const fromKey = getDateInputKey(fromDate);
    const toKey = getDateInputKey(toDate);
    return Boolean(fromKey && toKey && fromKey <= toKey);
}

loadOverView();
window.setInterval(() => loadOverView(), 900000);

// Initial render
renderMachines();
updateRealtimeOverview();

// Add event listener to filter
document.querySelectorAll('input[name="statusFilter"]').forEach(radio => {
    radio.addEventListener('change', (e) => {
        current_filter = e.target.value;
        renderMachines(current_filter);
    });
});


machineDashboard = bindWeavingMachineDashboard({ normalizeMachineId, isValidDateRange });
document.addEventListener('DOMContentLoaded', function() {

    // Khởi tạo tooltips cho Running Performance
    const tooltipTriggerList = [].slice.call(document.querySelectorAll('[data-bs-toggle="tooltip"]'));
    tooltipTriggerList.map(function (tooltipTriggerEl) {
        return new bootstrap.Tooltip(tooltipTriggerEl);
    });

    // 1. Khởi tạo Date Picker cho FROM và TO
    const datepickerOptions = {
        format: 'dd/mm/yyyy',
        autoclose: true,
        todayHighlight: true,
        endDate: new Date()
    };

    $('#history-from-date').datepicker(datepickerOptions).datepicker('setDate', new Date());
    $('#history-to-date').datepicker(datepickerOptions).datepicker('setDate', new Date());

    const initialStartDate = $('#history-from-date').datepicker('getDate');
    const initialEndDate = $('#history-to-date').datepicker('getDate');

    const excludePickerOptions = {
        format: 'dd/mm/yyyy',
        autoclose: false,
        todayHighlight: true,
        multidate: true,
        multidateSeparator: ",",
        startDate: initialStartDate,
        endDate: initialEndDate
    };

    $('#history-exclude-date').datepicker(excludePickerOptions);


    $('#history-from-date').on('changeDate', function(e) {
        $('#history-exclude-date').datepicker('setStartDate', e.date);
        const currentExcludeDates = $('#history-exclude-date').datepicker('getDates');
        const validDates = currentExcludeDates.filter(date => date >= e.date);
        $('#history-exclude-date').datepicker('setDates', validDates);
    });

    // Khi thay đổi 'to-date', cập nhật 'endDate' của 'exclude-date'
    $('#history-to-date').on('changeDate', function(e) {
        $('#history-exclude-date').datepicker('setEndDate', e.date);

        const currentExcludeDates = $('#history-exclude-date').datepicker('getDates');
        const validDates = currentExcludeDates.filter(date => date <= e.date);
        $('#history-exclude-date').datepicker('setDates', validDates);
    });


    $('#history-search-btn').on('click', function() {
        const fromDate = $('#history-from-date').val();
        const toDate = $('#history-to-date').val();
        const excludeDate = $('#history-exclude-date').val();

        const validRange = isValidDateRange(fromDate, toDate);
        $('#history-from-date, #history-to-date').toggleClass('is-invalid', !validRange);
        if (!validRange) {
            alert(t('Please select both the start date and the end date.'));
            return;
        }

        appliedOverviewFilters = { fromDate, toDate, excludeDateString: excludeDate };
        loadOverView();
    });

    $('#reset-to-today-btn').on('click', function() {
        const today = new Date();

        // Đặt lại ngày về hôm nay
        $('#history-from-date').datepicker('setDate', today);
        $('#history-to-date').datepicker('setDate', today);
        $('#history-exclude-date').datepicker('setDate', []); // Xóa ngày đã chọn

        // Cập nhật lại giới hạn cho ô exclude
        $('#history-exclude-date').datepicker('setStartDate', today);
        $('#history-exclude-date').datepicker('setEndDate', today);

        appliedOverviewFilters = {
            fromDate: $('#history-from-date').val(),
            toDate: $('#history-to-date').val(),
            excludeDateString: ''
        };
        $('#history-from-date, #history-to-date').removeClass('is-invalid');
        loadOverView();
    });
});


refreshPerformanceReport = bindWeavingPerformanceReport({
    modalElement: performanceModalElement,
    getState: () => ({
        data: last_overview_data,
        filters: appliedOverviewFilters,
        status: overviewDataStatus
    }),
    normalizeMachineId,
    openMachineDashboard: (machineId) => openMachineDashboard(machineId, true)
});
if (new URL(window.location.href).searchParams.has('machine')) {
    syncMachineModalWithUrl();
}
