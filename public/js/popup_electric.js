(function () {
    'use strict';

    const API_BASE = '/powermeter/api';
    const refreshIntervalMs = 30 * 60 * 1000;
    const colors = {
        rushHour: '#C0392B',
        normal: '#27AE60',
        offPeak: '#2980B9'
    };
    const charts = new Map();

    function getCurrentPeriod() {
        const now = new Date();
        const date = [
            now.getFullYear(),
            String(now.getMonth() + 1).padStart(2, '0'),
            String(now.getDate()).padStart(2, '0')
        ].join('-');

        return {
            now,
            date,
            yearMonth: date.slice(0, 7)
        };
    }

    function updateClock() {
        setText('popup-electric-clock', new Date().toLocaleString('en-GB', {
            hour12: false,
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
        }));
    }

    function updatePeriodLabels(period) {
        setText('popup-electric-today-label', period.now.toLocaleDateString('en-GB'));
        setText('popup-electric-month-label', period.now.toLocaleDateString('en-US', {
            month: 'long',
            year: 'numeric'
        }));
    }

    async function fetchJson(url) {
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`Request failed with status ${response.status}`);
        }
        return response.json();
    }

    function normalizeLocation(value) {
        return String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    }

    async function getElectricStations() {
        const response = await fetchJson(`${API_BASE}/pm_locations`);
        const locations = response.locations || [];
        const stationNumbers = ['1', '2'];
        const stations = stationNumbers.map((number) => locations.find((location) => {
            const normalized = normalizeLocation(location);
            return normalized.includes('electricstation') && normalized.endsWith(number);
        }));

        if (stations.some((station) => !station)) {
            throw new Error('Electric Station 1 or Electric Station 2 was not found');
        }

        return stations;
    }

    function classifyTimeFrame(value) {
        const timeFrame = String(value || '').toLowerCase();
        if (timeFrame.includes('off')) {
            return 'offPeak';
        }
        if (timeFrame.includes('rush')) {
            return 'rushHour';
        }
        return 'normal';
    }

    function buildHourlySeries(rows) {
        const values = {
            offPeak: Array(24).fill(0),
            normal: Array(24).fill(0),
            rushHour: Array(24).fill(0)
        };

        rows.forEach((row) => {
            const hour = Number(row.hour);
            if (hour >= 0 && hour < 24) {
                values[classifyTimeFrame(row.timeFrame)][hour] += Number(row.kwh) || 0;
            }
        });

        return values;
    }

    function buildDailySeries(rows, period) {
        const daysInMonth = new Date(
            period.now.getFullYear(),
            period.now.getMonth() + 1,
            0
        ).getDate();
        const values = {
            offPeak: Array(daysInMonth).fill(0),
            normal: Array(daysInMonth).fill(0),
            rushHour: Array(daysInMonth).fill(0)
        };

        rows.forEach((row) => {
            const day = Number(String(row.date || '').slice(-2));
            if (day >= 1 && day <= daysInMonth) {
                values[classifyTimeFrame(row.timeFrame)][day - 1] += Number(row.kwh) || 0;
            }
        });

        return values;
    }

    function sumSeries(values) {
        return Object.values(values).reduce(
            (total, series) => total + series.reduce((sum, value) => sum + value, 0),
            0
        );
    }

    function formatEnergy(value, maximumFractionDigits = 1) {
        return Number(value || 0).toLocaleString('en-US', {
            minimumFractionDigits: 0,
            maximumFractionDigits
        });
    }

    function formatCompactEnergy(value) {
        const number = Number(value) || 0;
        if (number >= 1000) {
            return `${(number / 1000).toFixed(1)}K`;
        }
        return formatEnergy(number, 0);
    }

    function renderChart(containerId, options) {
        const container = document.getElementById(containerId);
        if (!container || typeof ApexCharts === 'undefined') {
            return;
        }

        charts.get(containerId)?.destroy();
        container.innerHTML = '';

        const chart = new ApexCharts(container, options);
        chart.render();
        charts.set(containerId, chart);
    }

    function renderError(containerId) {
        const container = document.getElementById(containerId);
        charts.get(containerId)?.destroy();
        charts.delete(containerId);

        if (container) {
            container.innerHTML = '<div class="popup-electric-no-data">Unable to load electricity data</div>';
        }
    }

    function getBaseChartOptions(categories) {
        const isLargePresentation = document.body.classList.contains('popup-pre-page')
            && window.innerWidth >= 1400
            && window.innerHeight >= 900;

        return {
            chart: {
                height: isLargePresentation ? 345 : 320,
                type: 'line',
                stacked: true,
                stackOnlyBar: true,
                fontFamily: 'Nunito, sans-serif',
                toolbar: { show: false },
                animations: { enabled: false }
            },
            colors: [colors.offPeak, colors.normal, colors.rushHour],
            dataLabels: { enabled: false },
            grid: {
                borderColor: 'rgba(148, 163, 184, 0.18)',
                padding: { top: 0, right: 10, bottom: 0, left: 4 }
            },
            plotOptions: {
                bar: {
                    columnWidth: '72%',
                    borderRadius: 2
                }
            },
            xaxis: {
                categories,
                axisBorder: { show: false },
                axisTicks: { show: false },
                labels: {
                    style: {
                        colors: '#64748b',
                        fontSize: isLargePresentation ? '12px' : '11px'
                    }
                }
            },
            yaxis: {
                min: 0,
                title: {
                    text: 'Energy (kWh)',
                    style: { color: '#64748b', fontWeight: 500 }
                },
                labels: {
                    formatter: (value) => formatEnergy(value, 0),
                    style: { colors: '#64748b' }
                }
            },
            tooltip: {
                shared: true,
                intersect: false,
                y: {
                    formatter: (value) => `${formatEnergy(value)} kWh`
                }
            },
            legend: {
                position: 'bottom',
                horizontalAlign: 'center',
                fontSize: isLargePresentation ? '13px' : '12px',
                markers: { radius: 3 }
            },
            noData: {
                text: 'No data available',
                style: { color: '#94a3b8' }
            }
        };
    }

    function renderTodayChart(currentRows, compareRows) {
        const current = buildHourlySeries(currentRows);
        const compare = buildHourlySeries(compareRows);
        const compareTotal = Array.from(
            { length: 24 },
            (_, index) => compare.offPeak[index] + compare.normal[index] + compare.rushHour[index]
        );
        const options = getBaseChartOptions(
            Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, '0')}:00`)
        );

        options.series = [
            { name: 'Off-peak', type: 'column', data: current.offPeak },
            { name: 'Normal', type: 'column', data: current.normal },
            { name: 'Rush Hour', type: 'column', data: current.rushHour },
            { name: 'Yesterday', type: 'line', data: compareTotal }
        ];
        options.colors.push('#95a5a6');
        options.stroke = { width: [0, 0, 0, 3], curve: 'smooth' };

        renderChart('popup-electric-today-chart', options);
        setText('popup-electric-today-total', formatEnergy(sumSeries(current)));
    }

    function renderMonthChart(rows, period) {
        const values = buildDailySeries(rows, period);
        const dailyTotals = values.offPeak.map(
            (_, index) => values.offPeak[index] + values.normal[index] + values.rushHour[index]
        );
        const activeTotals = dailyTotals.filter((value) => value > 0);
        const average = activeTotals.length
            ? activeTotals.reduce((total, value) => total + value, 0) / activeTotals.length
            : 0;
        const options = getBaseChartOptions(
            Array.from({ length: dailyTotals.length }, (_, index) => String(index + 1))
        );

        options.series = [
            { name: 'Off-peak', type: 'column', data: values.offPeak },
            { name: 'Normal', type: 'column', data: values.normal },
            { name: 'Rush Hour', type: 'column', data: values.rushHour },
            { name: 'Average', type: 'line', data: Array(dailyTotals.length).fill(average) }
        ];
        options.colors.push('#e67e22');
        options.stroke = { width: [0, 0, 0, 3], curve: 'smooth', dashArray: [0, 0, 0, 5] };
        options.plotOptions.bar.dataLabels = {
            total: {
                enabled: true,
                offsetY: -4,
                formatter: (_, context) => {
                    const total = dailyTotals[context.dataPointIndex];
                    return total > 0 ? formatCompactEnergy(total) : '';
                },
                style: {
                    color: '#475569',
                    fontSize: '11px',
                    fontWeight: 700
                }
            }
        };
        options.grid.padding.top = 14;

        renderChart('popup-electric-month-chart', options);
        setText('popup-electric-month-total', formatEnergy(sumSeries(values)));
    }

    async function refresh() {
        const period = getCurrentPeriod();
        updatePeriodLabels(period);

        try {
            const stations = await getElectricStations();
            const hourlyUrls = stations.map((location) =>
                `${API_BASE}/kpi/hourly_breakdown?location=${encodeURIComponent(location)}&date=${period.date}`
            );
            const monthlyUrls = stations.map((location) =>
                `${API_BASE}/kpi/monthly_daily_breakdown?location=${encodeURIComponent(location)}&yearMonth=${period.yearMonth}`
            );
            const [hourlyResponses, monthlyResponses] = await Promise.all([
                Promise.all(hourlyUrls.map(fetchJson)),
                Promise.all(monthlyUrls.map(fetchJson))
            ]);

            renderTodayChart(
                hourlyResponses.flatMap((response) => response.current || []),
                hourlyResponses.flatMap((response) => response.compare || [])
            );
            renderMonthChart(
                monthlyResponses.flatMap((response) => response.breakdown || []),
                period
            );
        } catch (error) {
            console.error('Failed to refresh Electric Pop Up', error);
            renderError('popup-electric-today-chart');
            renderError('popup-electric-month-chart');
            setText('popup-electric-today-total', '--');
            setText('popup-electric-month-total', '--');
        }
    }

    function setText(id, value) {
        const element = document.getElementById(id);
        if (element) {
            element.textContent = value;
        }
    }

    function init() {
        updateClock();
        window.setInterval(updateClock, 1000);
        window.setInterval(refresh, refreshIntervalMs);
        refresh();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
