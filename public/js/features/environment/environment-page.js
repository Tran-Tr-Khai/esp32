import { createWebSocketClient } from '../../core/websocket-client.js';
import { createEnvironmentCharts } from './environment-charts.js';
import { createEnvironmentApiClient } from './environment-api-client.js';
import { createWebSocketClient } from '../../core/websocket-client.js';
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
    api.getChartData({ factory, time })
        .then((response) => {
            const { labels, temperatures, humidities, sounds, lights } = response;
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
            console.error('Error loading dashboard chart data.', error);
        });
}

function handleRealtimeSnapshot(snapshot) {
    renderFactoryStatusGrid('factory-grid', buildFactoryStatusFromRealtime(snapshot));
}

function startRealtime() {
    if (typeof window.WebSocket !== 'function') return null;

    const realtime = createWebSocketClient({
        path: '/ws/environment',
        pauseWhenHidden: true,
        stopOnPageHide: true,
        onMessage: handleRealtimeSnapshot,
        onMessageError: (error) => console.error('Invalid environment status message', error),
        onError: (error) => console.error('Environment WebSocket error', error)
    });

    realtime.start();
    return realtime;
}

function startRealtimeStatus() {
    const realtime = createWebSocketClient({
        path: '/environment/realtime',
        pauseWhenHidden: true,
        stopOnPageHide: true,
        onMessage: ({ factoryLastData }) => {
            renderFactoryStatusGrid('factory-grid', factoryLastData || []);
        },
        onError: (error) => console.error('Environment realtime connection failed.', error)
    });
    realtime.start();
}

function loadSensorSelection(factory) {
    $('#location').html('<option value="">All</option>');
    $('#sensor-select').html('<option value="">All</option>');

    return api
        .getSearch(factory)
        .then((response) => {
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
        })
        .catch((error) => {
            console.error('Error fetching sensor list.', error);
        });
}

function loadDetailsPage(page) {
    const factory = $('#factory').val();
    const location = $('#location').val();
    const sensor_id = $('#sensor-select').val();
    const time = $('#time').val();
    return api
        .getFilter({ factory, location, sensor_id, time, page })
        .then((response) => {
            const tableBody = $('#tableBody');
            const pagination = $('#pagination');

            tableBody.empty();
            pagination.empty();

            response.details.forEach((item, index) => {
                tableBody.append(`
                    <tr>
                        <td>${(response.currentPage - 1) * response.limit + index + 1}</td>
                        <td>${escapeHtml(item.sensor_id)}</td>
                        <td><span class="env-factory-tag">${escapeHtml(item.factory)}</span></td>
                        <td>${escapeHtml(item.location)}</td>
                        <td class="env-val-temp">${escapeHtml(item.temperature)}</td>
                        <td class="env-val-humidity">${escapeHtml(item.humidity)}</td>
                        <td class="env-val-sound">${escapeHtml(item.sound)}</td>
                        <td class="env-val-light">${escapeHtml(item.light)}</td>
                        <td>${escapeHtml(item.timestamp)}</td>
                    </tr>
                `);
            });

            window.createPageNumber('pagination', response.currentPage, response.totalPages);
        })
        .catch((error) => {
            console.error('Error loading dashboard table data.', error);
        });
}

function bindDetailsEvents() {
    $('#factory')
        .off('change.environment')
        .on('change.environment', function () {
            loadSensorSelection($(this).val()).then(() => loadDetailsPage(1));
        });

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

    $('#gotoPage')
        .off('keypress.environment')
        .on('keypress.environment', function (event) {
            if (event.which === 13) {
                const page = parseInt($(this).val(), 10);
                const minPage = parseInt($(this).attr('min'), 10);
                const maxPage = parseInt($(this).attr('max'), 10);

                if (page >= minPage && page <= maxPage) {
                    loadDetailsPage(page);
                } else {
                    alert('Invalid page number!');
                }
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
        $('#chart-time')
            .datepicker({
                format: 'dd/mm/yyyy',
                autoclose: true,
                todayHighlight: true
            })
            .datepicker('setDate', new Date());

        $('#btnViewChart').click((event) => {
            event.preventDefault();
            const selectedFactory = document.querySelector(
                'input[name="options-outlined"]:checked'
            ).id;
            const factory = selectedFactory.replace('factory', 'F').replace('-chart', '');
            const time = $('#chart-time').val() || new Date().toLocaleDateString('en-GB');
            getDataChart(factory, time);
        });

        loadWeather();

        document.querySelectorAll('input[name="options-outlined"]').forEach((radio) => {
            radio.addEventListener('change', function () {
                const factory = this.id.replace('factory', 'FACTORY').replace('-chart', '');
                const time = $('#chart-time').val();
                getDataChart(factory, time);
            });
        });

        document
            .querySelector('input[name="options-outlined"]:checked')
            .dispatchEvent(new Event('change'));
        refreshFactoryStatus();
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

            loadSensorSelection($('#factory').val() || '')
                .then(() => loadDetailsPage(1))
                .finally(() => bindDetailsEvents());
        }
    });
}
