import { createWebSocketClient } from '../../core/websocket-client.js';
import { createEnvironmentCharts } from './environment-charts.js';
import { createEnvironmentApiClient } from './environment-api-client.js';
import { renderEmptyState } from '../../core/empty-state.js';
import {
    buildWeatherWidgetData,
    escapeHtml,
    renderFactoryStatusGrid,
    renderWeatherWidgetMarkup
} from './environment-shared.js';

const api = createEnvironmentApiClient();
const $ = typeof window !== 'undefined' ? window.jQuery || window.$ : null;
let detailsPageReady = false;
let charts;
let detailsFilterTimer;
let realtime = null;
let chartRequestVersion = 0;
let sensorSelectionRequestVersion = 0;
let detailsRequestVersion = 0;

function renderChartEmptyState(message) {
    const wrapper = document.getElementById('environment-chart-wrap');
    const status = document.getElementById('environment-chart-status');
    if (!wrapper || !status) return;

    getCharts().destroyAll();
    wrapper.classList.add('is-empty');
    renderEmptyState(status, message, { variant: 'fill' });
    status.hidden = false;
}

function hasEnvironmentChartData({ temperatures, humidities, sounds, lights }) {
    return [temperatures, humidities, sounds, lights].some((series) =>
        Array.isArray(series) && series.some((value) =>
            value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
        )
    );
}

function clearChartEmptyState() {
    const wrapper = document.getElementById('environment-chart-wrap');
    const status = document.getElementById('environment-chart-status');
    wrapper?.classList.remove('is-empty');
    if (status) status.hidden = true;
}

function renderTableEmptyState(tableBody, message) {
    const cell = document.createElement('td');
    cell.colSpan = 9;
    renderEmptyState(cell, message, { variant: 'inline' });
    tableBody.empty().append($('<tr>').append(cell));
}

function scheduleDetailsFilter() {
    detailsRequestVersion += 1;
    window.clearTimeout(detailsFilterTimer);
    detailsFilterTimer = window.setTimeout(() => loadDetailsPage(1), 100);
}

function getCharts() {
    if (!charts) {
        charts = createEnvironmentCharts();
    }

    return charts;
}

function loadWeather() {
    api.getWeather()
        .then((data) => {
            const weather = buildWeatherWidgetData(data);
            if (weather) $('#weather-result').html(renderWeatherWidgetMarkup(weather));
        })
        .catch(() => {
            $('#weather-result').html(
                '<span class="env-weather-loading">Weather unavailable</span>'
            );
        });
}

function getDataChart(factory, time) {
    const requestVersion = ++chartRequestVersion;
    api.getChartData({ factory, time })
        .then((response) => {
            if (requestVersion !== chartRequestVersion) return;
            const { labels, temperatures, humidities, sounds, lights } = response;
            if (!hasEnvironmentChartData({ temperatures, humidities, sounds, lights })) {
                renderChartEmptyState('No data available');
                return;
            }

            clearChartEmptyState();
            getCharts().renderTrend({
                chartId: 'chartjs-dashboard-line',
                labels,
                temperatures,
                humidities,
                sounds,
                lights
            });
        })
        .catch((error) => {
            if (requestVersion !== chartRequestVersion) return;
            renderChartEmptyState('Data unavailable');
            console.error('Error loading dashboard chart data.', error);
        });
}

function startRealtimeStatus() {
    if (realtime) return realtime;

    realtime = createWebSocketClient({
        path: '/environment/realtime',
        pauseWhenHidden: true,
        stopOnPageHide: true,
        onMessage: ({ factoryLastData }) => {
            renderFactoryStatusGrid('factory-grid', factoryLastData || []);
        },
        onError: (error) => console.error('Environment realtime connection failed.', error)
    });
    realtime.start();
    return realtime;
}

window.addEventListener('pageshow', (event) => {
    if (event.persisted) realtime?.start();
});

function loadSensorSelection(factory) {
    const requestVersion = ++sensorSelectionRequestVersion;
    $('#location').html('<option value="">All</option>');
    $('#sensor-select').html('<option value="">All</option>');

    return api
        .getSearch(factory)
        .then((response) => {
            if (requestVersion !== sensorSelectionRequestVersion || $('#factory').val() !== factory) {
                return false;
            }
            if (response.sensors) {
                const locations = new Set();
                $.each(response.sensors, function (index, sensor) {
                    locations.add(sensor.location);
                    $('#sensor-select').append(
                        `<option value="${escapeHtml(sensor.sensor_id)}">${escapeHtml(sensor.sensor_id)}</option>`
                    );
                });
                [...locations]
                    .filter(Boolean)
                    .sort()
                    .forEach((location) => {
                        $('#location').append(
                            `<option value="${escapeHtml(location)}">${escapeHtml(location)}</option>`
                        );
                    });
            }
            return true;
        })
        .catch((error) => {
            if (requestVersion !== sensorSelectionRequestVersion) return false;
            console.error('Error fetching sensor list.', error);
            return false;
        });
}

function loadDetailsPage(page) {
    const requestVersion = ++detailsRequestVersion;
    const factory = $('#factory').val();
    const location = $('#location').val();
    const sensor_id = $('#sensor-select').val();
    const time = $('#time').val();
    $('#tableBody').html(
        '<tr><td colspan="9" class="text-center text-muted">Loading...</td></tr>'
    );
    $('#pagination').empty();
    return api
        .getFilter({ factory, location, sensor_id, time, page })
        .then((response) => {
            if (
                requestVersion !== detailsRequestVersion ||
                factory !== $('#factory').val() ||
                location !== $('#location').val() ||
                sensor_id !== $('#sensor-select').val() ||
                time !== $('#time').val()
            ) return;

            const tableBody = $('#tableBody');
            const pagination = $('#pagination');

            tableBody.empty();
            pagination.empty();

            if (!response.details?.length) {
                renderTableEmptyState(tableBody, 'No data available');
                return;
            }

            response.details.forEach((item, index) => {
                tableBody.append(`
                    <tr>
                        <td class="mro-cell-number">${(response.currentPage - 1) * response.limit + index + 1}</td>
                        <td>${escapeHtml(item.sensor_id)}</td>
                        <td><span class="env-factory-tag">${escapeHtml(item.factory)}</span></td>
                        <td>${escapeHtml(item.location)}</td>
                        <td class="env-val-temp mro-cell-number">${escapeHtml(item.temperature)}</td>
                        <td class="env-val-humidity mro-cell-number">${escapeHtml(item.humidity)}</td>
                        <td class="env-val-sound mro-cell-number">${escapeHtml(item.sound)}</td>
                        <td class="env-val-light mro-cell-number">${escapeHtml(item.light)}</td>
                        <td>${escapeHtml(item.timestamp)}</td>
                    </tr>
                `);
            });

            window.createPageNumber('pagination', response.currentPage, response.totalPages);
        })
        .catch((error) => {
            if (requestVersion !== detailsRequestVersion) return;
            renderTableEmptyState($('#tableBody'), 'Data unavailable');
            $('#pagination').empty();
            console.error('Error loading dashboard table data.', error);
        });
}

function bindDetailsEvents() {
    $('#factory')
        .off('change.environment')
        .on('change.environment', function () {
            window.clearTimeout(detailsFilterTimer);
            detailsRequestVersion += 1;
            const factory = $(this).val();
            $('#tableBody').html(
                '<tr><td colspan="9" class="text-center text-muted">Loading...</td></tr>'
            );
            $('#pagination').empty();
            loadSensorSelection(factory).then(() => {
                if ($('#factory').val() === factory) loadDetailsPage(1);
            });
        });

    $('#location, #sensor-select')
        .off('change.environment')
        .on('change.environment', scheduleDetailsFilter);

    $('#time')
        .off('changeDate.environment change.environment')
        .on('changeDate.environment change.environment', scheduleDetailsFilter);

    $('#filterForm')
        .off('submit.environment')
        .on('submit.environment', function (event) {
            event.preventDefault();
            loadDetailsPage(1);
        });

    $(document)
        .off('click.environment', '.page-link')
        .on('click.environment', '.page-link', function (event) {
            event.preventDefault();
            loadDetailsPage($(this).data('page'));
        });

    $(document)
        .off('keydown.environment', '#gotoPage')
        .on('keydown.environment', '#gotoPage', function (event) {
            if (event.key !== 'Enter') return;
            event.preventDefault();

            const page = parseInt($(this).val(), 10);
            const minPage = parseInt($(this).attr('min'), 10);
            const maxPage = parseInt($(this).attr('max'), 10);

            if (page >= minPage && page <= maxPage) {
                loadDetailsPage(page);
            } else {
                alert('Invalid page number!');
            }
        });

    $('#btnExportExcel')
        .off('click.environment')
        .on('click.environment', function (event) {
            event.preventDefault();
            const factory = $('#factory').val();
            const location = $('#location').val();
            const sensor_id = $('#sensor-select').val();
            const time = $('#time').val();
            window.location.href = api.exportExcel({ factory, location, sensor_id, time });
        });
}

if ($) {
    $(document).ready(() => {
        const chartDate = $('#chart-time').datepicker({
            format: 'dd/mm/yyyy',
            autoclose: true,
            todayHighlight: true
        });
        chartDate.datepicker('setDate', new Date());

        const loadSelectedChart = () => {
            const selectedFactory = document.querySelector(
                'input[name="options-outlined"]:checked'
            );
            if (!selectedFactory) return;

            const factory = selectedFactory.id.replace('factory', 'FACTORY').replace('-chart', '');
            const time = $('#chart-time').val() || new Date().toLocaleDateString('en-GB');
            getDataChart(factory, time);
        };

        let chartFilterTimer;
        chartDate.on('changeDate.environment change.environment', () => {
            window.clearTimeout(chartFilterTimer);
            chartFilterTimer = window.setTimeout(loadSelectedChart, 100);
        });

        loadWeather();

        document.querySelectorAll('input[name="options-outlined"]').forEach((radio) => {
            radio.addEventListener('change', function () {
                loadSelectedChart();
            });
        });

        document
            .querySelector('input[name="options-outlined"]:checked')
            .dispatchEvent(new Event('change'));
        startRealtimeStatus();

        if ($('#filterForm').length && !detailsPageReady) {
            detailsPageReady = true;
            $('#time')
                .datepicker({
                    format: 'dd/mm/yyyy',
                    autoclose: true,
                    todayHighlight: true
                })
                .datepicker('setDate', new Date());

            bindDetailsEvents();
            const initialFactory = $('#factory').val() || '';
            loadSensorSelection(initialFactory)
                .then(() => {
                    if ($('#factory').val() === initialFactory) loadDetailsPage(1);
                });
        }
    });
}
