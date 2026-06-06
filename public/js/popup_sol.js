(function () {
    'use strict';

    const API_BASE = '/api/sol';
    const charts = new Map();
    const refreshIntervalMs = 30 * 60 * 1000;
    const barValueLabels = {
        id: 'popupSolBarValueLabels',
        afterDatasetsDraw(chart, _, options) {
            const dataset = chart.data.datasets[0];
            const elements = chart.getDatasetMeta(0).data;
            const context = chart.ctx;

            context.save();
            context.font = `700 ${options.fontSize || 10}px Inter, sans-serif`;
            context.textAlign = 'center';
            context.textBaseline = 'middle';

            elements.forEach((bar, index) => {
                const value = Number(dataset.data[index]);
                const barHeight = Math.abs(bar.base - bar.y);
                if (value <= 0 || barHeight < 24) {
                    return;
                }

                const label = value >= 1000
                    ? `${(value / 1000).toFixed(1)}K`
                    : String(Math.round(value));
                const paddingX = 6;
                const badgeHeight = 18;
                const badgeWidth = context.measureText(label).width + (paddingX * 2);
                const badgeX = bar.x - (badgeWidth / 2);
                const badgeY = bar.y + 5;

                context.fillStyle = 'rgba(100, 116, 139, 0.82)';
                context.beginPath();
                context.roundRect(badgeX, badgeY, badgeWidth, badgeHeight, 4);
                context.fill();

                context.fillStyle = '#ffffff';
                context.fillText(label, bar.x, badgeY + (badgeHeight / 2));
            });

            context.restore();
        }
    };

    function getCurrentPeriod() {
        const now = new Date();
        return {
            now,
            date: [
                now.getFullYear(),
                String(now.getMonth() + 1).padStart(2, '0'),
                String(now.getDate()).padStart(2, '0')
            ].join('-'),
            year: now.getFullYear(),
            month: now.getMonth() + 1
        };
    }

    function updateClock() {
        const clock = document.getElementById('popup-sol-clock');
        if (!clock) {
            return;
        }

        clock.textContent = new Date().toLocaleString('en-GB', {
            hour12: false,
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
        });
    }

    function updatePeriodLabels(period) {
        const monthLabel = period.now.toLocaleDateString('en-US', {
            month: 'long',
            year: 'numeric'
        });

        setText('popup-sol-period', period.now.toLocaleDateString('en-GB'));
        setText('popup-sol-month-label', monthLabel);
    }

    async function fetchJson(url) {
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`Request failed with status ${response.status}`);
        }
        return response.json();
    }

    function createChart(canvasId, type, labels, generation) {
        const canvas = document.getElementById(canvasId);
        if (!canvas || typeof Chart === 'undefined') {
            return;
        }

        charts.get(canvasId)?.destroy();

        const isLargePresentation = document.body.classList.contains('popup-pre-page')
            && window.innerWidth >= 1400
            && window.innerHeight >= 900;

        const chart = new Chart(canvas, {
            type,
            data: {
                labels,
                datasets: [{
                    label: 'Generation',
                    data: generation,
                    borderColor: '#f59e0b',
                    backgroundColor: type === 'line'
                        ? 'rgba(255, 193, 7, 0.16)'
                        : 'rgba(255, 193, 7, 0.45)',
                    borderWidth: isLargePresentation ? 2 : 1,
                    borderRadius: type === 'bar' ? 2 : 0,
                    borderSkipped: false,
                    maxBarThickness: isLargePresentation ? 46 : 38,
                    categoryPercentage: 0.8,
                    barPercentage: 0.88,
                    fill: type === 'line',
                    tension: 0.3,
                    pointRadius: 0,
                    pointHoverRadius: 5
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                scales: {
                    x: {
                        border: { display: false },
                        grid: { display: false },
                        ticks: {
                            autoSkip: false,
                            color: '#64748b',
                            font: { size: isLargePresentation ? 13 : 11, weight: '400' },
                            padding: 8,
                            maxRotation: 0
                        }
                    },
                    y: {
                        beginAtZero: true,
                        border: { display: false },
                        title: {
                            display: true,
                            text: 'Generation (kWh)',
                            color: '#64748b',
                            font: { size: isLargePresentation ? 13 : 11, weight: '400' }
                        },
                        grid: { color: 'rgba(148, 163, 184, 0.16)' },
                        ticks: {
                            color: '#64748b',
                            font: { size: isLargePresentation ? 13 : 11, weight: '600' }
                        }
                    }
                },
                plugins: {
                    popupSolBarValueLabels: {
                        fontSize: isLargePresentation ? 12 : 10
                    },
                    tooltip: {
                        backgroundColor: 'rgba(15, 23, 42, 0.92)',
                        padding: 12,
                        callbacks: {
                            label: (context) => ` ${formatEnergy(context.parsed.y)} kWh`
                        }
                    }
                }
            },
            plugins: type === 'bar' ? [barValueLabels] : []
        });

        charts.set(canvasId, chart);
    }

    async function loadTodayGeneration(period) {
        const [hourly, daily] = await Promise.all([
            fetchJson(`${API_BASE}/hourly-generation?date=${period.date}`),
            fetchJson(`${API_BASE}/daily?date=${period.date}`)
        ]);
        const chartTotal = sum(hourly.generation);
        const dailyTotal = daily.data?.inverter_production_kwh;

        createChart('popup-sol-today-chart', 'line', hourly.labels || [], hourly.generation || []);
        setText('popup-sol-today-total', formatEnergy(dailyTotal ?? chartTotal));
    }

    async function loadMonthGeneration(period) {
        const data = await fetchJson(`${API_BASE}/daily-generation?year=${period.year}&month=${period.month}`);
        createChart('popup-sol-month-chart', 'bar', data.labels || [], data.generation || []);
        setText('popup-sol-month-total', formatEnergy(sum(data.generation)));
    }

    async function refresh() {
        const period = getCurrentPeriod();
        updatePeriodLabels(period);

        const results = await Promise.allSettled([
            loadTodayGeneration(period),
            loadMonthGeneration(period)
        ]);

        results.forEach((result) => {
            if (result.status === 'rejected') {
                console.error('Failed to refresh Solar Pop Up', result.reason);
            }
        });
    }

    function sum(values = []) {
        return values.reduce((total, value) => total + (Number(value) || 0), 0);
    }

    function formatEnergy(value) {
        return Number(value || 0).toLocaleString('en-US', {
            minimumFractionDigits: 1,
            maximumFractionDigits: 1
        });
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
