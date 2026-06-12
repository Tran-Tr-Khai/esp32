import { createApiClient } from '../../core/api-client.js';
import { createEnvironmentCharts } from './environment-charts.js';
import { renderFactoryStatusGrid, renderWeatherWidgetMarkup } from './environment-shared.js';

const api = createApiClient();
const $ = typeof window !== 'undefined' ? (window.jQuery || window.$) : null;
let detailsPageReady = false;
let charts;

function getCharts() {
    if (!charts) {
        charts = createEnvironmentCharts();
    }

    return charts;
}

function loadWeather() {
    api.get('/api/environment/weather')
        .then((data) => {
            if (!data) return;

            const temp = Math.round(data.main.temp);
            const icon = data.weather[0].icon;
            const iconUrl = `https://openweathermap.org/img/wn/${icon}@2x.png`;
            const windSpeed = Math.round(data.wind.speed * 3.6);

            $('#weather-result').html(renderWeatherWidgetMarkup({
                iconUrl,
                temp,
                main: data.weather[0].main,
                humidity: data.main.humidity,
                windSpeed
            }));
        })
        .catch(() => {
            $('#weather-result').html('<span class="env-weather-loading">Weather unavailable</span>');
        });
}

function getDataChart(factory, time) {
    const params = new URLSearchParams({ factory, time });

    api.get(`/api/environment/chart-data?${params.toString()}`)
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

function refreshFactoryStatus() {
    api.get('/api/environment/factory-status')
        .then((response) => {
            renderFactoryStatusGrid('factory-grid', response.factoryLastData || []);
        })
        .catch((error) => {
            console.error('Error loading factory status.', error);
        });
}

function loadSensorSelection(factory) {
    $('#location').html('<option value="">All</option>');
    $('#sensor-select').html('<option value="">All</option>');

    const params = new URLSearchParams({ factory });

    return api.get(`/api/environment/search?${params.toString()}`)
        .then((response) => {
            if (response.sensors) {
                $.each(response.sensors, function (index, sensor) {
                    $('#sensor-select').append(
                        `<option value="${sensor.sensor_id}">${sensor.sensor_id}</option>`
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
    const params = new URLSearchParams({ factory, location, sensor_id, time, page });

    return api.get(`/api/environment/filter?${params.toString()}`)
        .then((response) => {
            const tableBody = $('#tableBody');
            const pagination = $('#pagination');

            tableBody.empty();
            pagination.empty();

            response.details.forEach((item, index) => {
                tableBody.append(`
                    <tr>
                        <td>${(response.currentPage - 1) * response.limit + index + 1}</td>
                        <td>${item.sensor_id}</td>
                        <td><span class="env-factory-tag">${item.factory}</span></td>
                        <td>${item.location}</td>
                        <td class="env-val-temp">${item.temperature}</td>
                        <td class="env-val-humidity">${item.humidity}</td>
                        <td class="env-val-sound">${item.sound}</td>
                        <td class="env-val-light">${item.light}</td>
                        <td>${item.timestamp}</td>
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
    $('#factory').off('change.environment').on('change.environment', function () {
        loadSensorSelection($(this).val()).then(() => loadDetailsPage(1));
    });

    $('#filterForm').off('submit.environment').on('submit.environment', function (event) {
        event.preventDefault();
        loadDetailsPage(1);
    });

    $(document).off('click.environment', '.page-link').on('click.environment', '.page-link', function (event) {
        event.preventDefault();
        loadDetailsPage($(this).data('page'));
    });

    $('#gotoPage').off('keypress.environment').on('keypress.environment', function (event) {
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

    $('#btnExportExcel').off('click.environment').on('click.environment', function (event) {
        event.preventDefault();
        const factory = $('#factory').val();
        const location = $('#location').val();
        const sensor_id = $('#sensor-select').val();
        const time = $('#time').val();
        const queryString = $.param({ factory, location, sensor_id, time });

        window.location.href = `/api/environment/export-excel?${queryString}`;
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
            const selectedFactory = document.querySelector('input[name="options-outlined"]:checked').id;
            const factory = selectedFactory.replace('factory', 'F').replace('-chart', '');
            const time = $('#chart-time').val() || new Date().toLocaleDateString('en-GB');
            getDataChart(factory, time);
        });

        loadWeather();

        document.querySelectorAll('input[name="options-outlined"]').forEach((radio) => {
            radio.addEventListener('change', function () {
                const factory = this.id.replace('factory', 'F').replace('-chart', '');
                const time = $('#chart-time').val();
                getDataChart(factory, time);
            });
        });

        document.querySelector('input[name="options-outlined"]:checked').dispatchEvent(new Event('change'));
        refreshFactoryStatus();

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

    setInterval(refreshFactoryStatus, 300000);
}
