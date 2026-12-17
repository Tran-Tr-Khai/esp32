import {
    convertDecimalHoursToTime,
    formatMachineId,
    getMaxPercentPassedToday
} from './machine-utils.js';
import { invalidateLast5Timelines, loadLast5Timelines } from './timeline.js';
import { weavingApi } from './weaving-api.js';

const t = (source) => window.AppI18n?.t?.(source) || source;
const $ = window.jQuery || window.$;

export function bindWeavingMachineDashboard({ normalizeMachineId, isValidDateRange }) {
    const machineDashboardModalElement = document.getElementById('machineDashboardModal');
    let machineOverviewRequestVersion = 0;
    let monthlyPerformanceRequestVersion = 0;
    let machineDashboardDateTimer;
    let machineDashboardMonthTimer;
    $('#machineDashboardModal').on('show.bs.modal', function (e) {
        if (e.target !== this) return;
        $('#from-date, #to-date, #monthpicker').off('.machineDashboardFilters');
        $('#from-date').datepicker({
            format: 'dd/mm/yyyy', // Format to match your filter
            autoclose: true,
            todayHighlight: true
        }).datepicker('setDate', new Date());
        $('#to-date').datepicker({
            format: 'dd/mm/yyyy', // Format to match your filter
            autoclose: true,
            todayHighlight: true
        }).datepicker('setDate', new Date());

        $('#monthpicker').datepicker({
            format: "mm/yyyy",       // show month/year only
            startView: "months",     // start view at months
            minViewMode: "months",   // limit selection to months only
            autoclose: true
        }).datepicker('setDate', new Date());

        const scheduleDateRangeRefresh = () => {
            window.clearTimeout(machineDashboardDateTimer);
            machineOverviewRequestVersion += 1;
            invalidateLast5Timelines();
            machineDashboardDateTimer = window.setTimeout(refreshMachineDashboardDateRange, 0);
        };
        const scheduleMonthRefresh = () => {
            window.clearTimeout(machineDashboardMonthTimer);
            monthlyPerformanceRequestVersion += 1;
            machineDashboardMonthTimer = window.setTimeout(() => {
                const machineId = getMachineId();
                if (machineId) handleLoadRunningPercentInMonth(machineId);
            }, 0);
        };

        $('#from-date, #to-date').on(
            'changeDate.machineDashboardFilters change.machineDashboardFilters',
            scheduleDateRangeRefresh
        );
        $('#monthpicker').on(
            'changeDate.machineDashboardFilters change.machineDashboardFilters',
            scheduleMonthRefresh
        );

        const machine_id = $('#machineDashboardModal').attr('data-id');
        $('#machine-id').val(formatMachineId(machine_id));
        const from_date = $('#from-date').val();
        const to_date = $('#to-date').val();

        loadMachineOverview(machine_id, from_date, to_date);
        loadLast5Timelines(machine_id, to_date);
        handleLoadRunningPercentInMonth(machine_id);
    });

    $('#machineDashboardModal').on('hidden.bs.modal', function () {
        window.clearTimeout(machineDashboardDateTimer);
        window.clearTimeout(machineDashboardMonthTimer);
        machineOverviewRequestVersion += 1;
        monthlyPerformanceRequestVersion += 1;
        invalidateLast5Timelines();
    });

    function getMachineId() {
        const machineId = normalizeMachineId(String($('#machine-id').val() || '').replace(/^#/, ''));
        if (!machineId) {
            alert(t('Machine ID invalid!'));
            return '';
        }
        return machineId;
    }

    function refreshMachineDashboardDateRange() {
        const fromDate = $('#from-date').val();
        const toDate = $('#to-date').val();
        const validRange = isValidDateRange(fromDate, toDate);
        $('#from-date, #to-date').toggleClass('is-invalid', !validRange);
        if (!validRange) {
            machineOverviewRequestVersion += 1;
            invalidateLast5Timelines();
            clearMachineDateRangeResults();
            return;
        }
        const machineId = getMachineId();
        if (!machineId) return;

        loadMachineOverview(machineId, fromDate, toDate);
        loadLast5Timelines(machineId, toDate);
    }

    function clearMachineDateRangeResults() {
        $('#percent-running, #max-percent, #sub-percent, #time-running, #time-stopped, #time-changeover').text('—');
        const timelineContainer = document.getElementById('multi-day-timelines');
        if (!timelineContainer) return;
        const message = document.createElement('p');
        message.className = 'text-muted text-center py-3';
        message.textContent = t('Select a valid date range to view the timeline.');
        timelineContainer.replaceChildren(message);
    }

    function loadMachineOverview(machine_id, from_date, to_date) {
        const requestVersion = ++machineOverviewRequestVersion;
        const requestedMachineId = normalizeMachineId(machine_id);
        clearMachineDateRangeResults();
        weavingApi.getMachinePerformance(machine_id, { from_date, to_date })
            .done(function (response) {
                if (
                    requestVersion !== machineOverviewRequestVersion ||
                    requestedMachineId !== normalizeMachineId(machineDashboardModalElement.dataset.id)
                ) return;
                if (response.workingTime) {
                    const {
                        percentRunning,
                        timeRunning,
                        timeStopped,
                        timeChangeOver
                    } = response.workingTime;

                    $('#machine-id').val(formatMachineId(machine_id));

                    const percent = getMaxPercentPassedToday(from_date, to_date);
                    $('#max-percent').text(`${percent}%`);
                    $('#sub-percent').text(`(${-(percent - percentRunning).toFixed(2)}%)`);
                    $('#percent-running').text(`${percentRunning}%`);
                    $('#time-running').text(convertDecimalHoursToTime(timeRunning));
                    $('#time-stopped').text(convertDecimalHoursToTime(timeStopped));
                    $('#time-changeover').text(convertDecimalHoursToTime(timeChangeOver));
                }
            })
            .fail(function (_xhr, status) {
                if (status === 'abort' || requestVersion !== machineOverviewRequestVersion) return;
                if (requestedMachineId !== normalizeMachineId(machineDashboardModalElement.dataset.id)) return;
                clearMachineDateRangeResults();
            });
    }

    function handleLoadRunningPercentInMonth(machineId) {
        const val = $('#monthpicker').val(); // Format: mm/yyyy
        if (!/^(0?[1-9]|1[0-2])\/\d{4}$/.test(val || '')) {
            setMonthlyCalendarState(t('Select Month'));
            return;
        }

        const parts = val.split('/');
        const month = parseInt(parts[0], 10) - 1;
        const year = parseInt(parts[1], 10);

        loadPercentRunningMonth(machineId, month, year);
    }

    function loadPercentRunningMonth(machine_id, month, year) {
        const requestVersion = ++monthlyPerformanceRequestVersion;
        const requestedMachineId = normalizeMachineId(machine_id);
        const date = '01/' + (month + 1) + '/' + year;
        setMonthlyCalendarState(t('Loading...'));
        weavingApi.getMachineMonthlyPerformance(machine_id, date)
            .done(function (response) {
                if (
                    requestVersion !== monthlyPerformanceRequestVersion ||
                    requestedMachineId !== normalizeMachineId(machineDashboardModalElement.dataset.id)
                ) return;
                const data = response.data || [];
                const percentRunning = {};
                const percentStopped = {};
                const percentChangeover = {};
                for (const entry of data) {
                    const day = new Date(entry.date).getDate();
                    percentRunning[day] = parseFloat(entry.percent_running || 0).toFixed(0);
                    percentStopped[day] = parseFloat(entry.percent_stopped || 0).toFixed(0);
                    percentChangeover[day] = parseFloat(entry.percent_changeover || 0).toFixed(0);
                }
                generateCalendar(month, year, percentRunning, percentStopped, percentChangeover);
            })
            .fail(function (_xhr, status) {
                if (status === 'abort' || requestVersion !== monthlyPerformanceRequestVersion) return;
                if (requestedMachineId !== normalizeMachineId(machineDashboardModalElement.dataset.id)) return;
                console.error('Failed to load monthly weaving performance.');
                setMonthlyCalendarState(t('Failed to load monthly performance.'));
            });
    }

    function setMonthlyCalendarState(message) {
        const calendar = document.getElementById('calendar');
        if (!calendar) return;

        calendar.replaceChildren();
        const state = document.createElement('div');
        state.className = 'calendar-state';
        state.setAttribute('role', 'status');
        state.setAttribute('aria-live', 'polite');
        state.textContent = message;
        calendar.appendChild(state);
    }

    function createDayCell(day, month, year, running, stopped, changeover) {
        const cell = document.createElement('div');
        cell.classList.add('day-cell');

        const today = new Date();
        const cellDate = new Date(year, month, day);

        const isToday =
            day === today.getDate() &&
            month === today.getMonth() &&
            year === today.getFullYear();

        const isFuture = cellDate > today;

        if (isToday) {
            cell.classList.add('today');
        }

        if (Number(running) + Number(stopped) + Number(changeover) > 100) {
            stopped = 100 - running - changeover; // ensure 100%
        }

        cell.title = `${day}/${month + 1}/${year}
    ${t('Running')}: ${running}%
    ${t('Stopped')}: ${stopped}%
    ${t('Changeover')}: ${changeover}%`;
        const dayNum = document.createElement('div');
        dayNum.classList.add('day-number');
        dayNum.textContent = day;
        cell.appendChild(dayNum);

        if (!isFuture) {
            const badgesContainer = document.createElement('div');
            badgesContainer.classList.add('percent-badges');

            const runningBadge = document.createElement('div');
            runningBadge.classList.add('percent-badge', 'running-badge', running > 0 ? 'high-value' : 'low-value');
            runningBadge.textContent = `${running}%`;
            badgesContainer.appendChild(runningBadge);

            const stoppedBadge = document.createElement('div');
            stoppedBadge.classList.add('percent-badge', 'stopped-badge', stopped > 0 ? 'high-value' : 'low-value');
            stoppedBadge.textContent = `${stopped}%`;
            badgesContainer.appendChild(stoppedBadge);

            const changeoverBadge = document.createElement('div');
            changeoverBadge.classList.add('percent-badge', 'changeover-badge', changeover > 0 ? 'high-value' : 'low-value');
            changeoverBadge.textContent = `${changeover}%`;
            badgesContainer.appendChild(changeoverBadge);

            cell.appendChild(badgesContainer);
        }

        return cell;
    }


    function generateCalendar(month, year, percentRunning, percentStopped, percentChangeover) {
        const calendar = document.getElementById('calendar');
        calendar.innerHTML = ''; // Clear existing content

        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const firstDay = new Date(year, month, 1).getDay(); // 0 = Sunday

        // Add blank cells before the 1st day
        for (let i = 0; i < firstDay; i++) {
            const emptyCell = document.createElement('div');
            calendar.appendChild(emptyCell);
        }

        // Add days
        for (let day = 1; day <= daysInMonth; day++) {
            calendar.appendChild(createDayCell(day, month, year, percentRunning[day] || 0, percentStopped[day] || 0, percentChangeover[day] || 0));
        }
    }


    return {
        getMachineId,
        refreshMonthly: handleLoadRunningPercentInMonth
    };
}
