import { createPoller } from '../../core/poller.js';
import {
    formatDate,
    toLocalDateKey,
    toLocalMonthKey
} from '../../core/date-formatters.js';
import { formatEnergy } from '../../core/number-formatters.js';
import { onReady, setText } from '../../core/dom-utils.js';
import { createSolarApiClient } from './solar-api-client.js';
import { createSolarCharts } from './solar-charts.js';

const REFRESH_INTERVAL_MS = 30 * 60 * 1000;

function getCurrentPeriod(now = new Date()) {
    return {
        now,
        date: toLocalDateKey(now),
        yearMonth: toLocalMonthKey(now)
    };
}

function isLargePresentation() {
    return (
        document.body.classList.contains('popup-pre-page') &&
        window.innerWidth >= 1400 &&
        window.innerHeight >= 900
    );
}

function updateClock() {
    setText(
        'popup-sol-clock',
        new Date().toLocaleTimeString('en-GB', {
            hour12: false,
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
        })
    );
}

function updatePeriodLabels(period) {
    setText('popup-sol-period', formatDate(period.now));
    setText(
        'popup-sol-month-label',
        formatDate(period.now, {
            locale: 'en-US',
            options: { month: 'long', year: 'numeric' }
        })
    );
}

export function createSolarPopupPage({
    api = createSolarApiClient(),
    charts = createSolarCharts(),
    intervalMs = REFRESH_INTERVAL_MS
} = {}) {
    async function loadTodayGeneration(period) {
        const data = await api.getGenerationToday(period.date);
        const generation = data.series?.[0]?.values || [];

        charts.renderToday({
            labels: data.labels || [],
            generation,
            isLargePresentation: isLargePresentation()
        });
        setText('popup-sol-today-total', formatEnergy(data.total));
    }

    async function loadMonthGeneration(period) {
        const data = await api.getGenerationMonth(period.yearMonth);
        const generation = data.series?.[0]?.values || [];

        charts.renderMonth({
            labels: data.labels || [],
            generation,
            isLargePresentation: isLargePresentation()
        });
        setText('popup-sol-month-total', formatEnergy(data.total));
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

    const dataPoller = createPoller(refresh, {
        intervalMs,
        runImmediately: true,
        onError: (error) => console.error('Failed to refresh Solar Pop Up', error)
    });
    const clockPoller = createPoller(updateClock, {
        intervalMs: 1000,
        runImmediately: true
    });

    function start() {
        dataPoller.start();
        clockPoller.start();
        dataPoller.bindToPageLifecycle();
        clockPoller.bindToPageLifecycle();
        window.addEventListener('pagehide', charts.destroyAll);
        window.addEventListener('beforeunload', charts.destroyAll);
    }

    return {
        refresh,
        start,
        stop() {
            dataPoller.stop();
            clockPoller.stop();
            charts.destroyAll();
        }
    };
}

onReady(() => {
    createSolarPopupPage().start();
});
