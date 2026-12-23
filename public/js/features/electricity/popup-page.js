import { formatDate, toLocalDateKey, toLocalMonthKey } from '../../core/date-formatters.js';
import { onReady, setHidden, setText } from '../../core/dom-utils.js';
import { formatEnergy } from '../../core/number-formatters.js';
import { createPoller } from '../../core/poller.js';
import { createElectricityApiClient } from './api-client.js';
import { createElectricityCharts } from './charts.js';

const REFRESH_INTERVAL_MS = 30 * 60 * 1000;

function getDisplayLocale() {
    return globalThis.AppI18n?.getLanguage?.() === 'vi' ? 'vi-VN' : 'en-GB';
}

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
        'popup-electric-clock',
        new Date().toLocaleTimeString('en-GB', {
            hour12: false,
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
        })
    );
}

function updatePeriodLabels(period) {
    const locale = getDisplayLocale();
    setText('popup-electric-today-label', formatDate(period.now, { locale }));
    setText(
        'popup-electric-month-label',
        formatDate(period.now, {
            locale,
            options: { month: 'long', year: 'numeric' }
        })
    );
}

function setChartState(chartId, errorId, isError, messageKey) {
    setHidden(chartId, isError);
    setHidden(errorId, !isError);
    const message = document.querySelector(`#${errorId} [data-i18n]`);
    if (message && messageKey) {
        message.dataset.i18n = messageKey;
        setText(message, globalThis.AppI18n?.t?.(messageKey) || messageKey);
    }
}

export function createElectricityPopupPage({
    api = createElectricityApiClient(),
    charts = createElectricityCharts(),
    intervalMs = REFRESH_INTERVAL_MS
} = {}) {
    let started = false;
    let removePageLifecycle = null;

    function handleLanguageChange() {
        if (!started) return;
        refresh().catch((error) => console.error('Failed to translate Electric Pop Up', error));
    }

    async function loadTodayConsumption(period) {
        const data = await api.consumption.today(period.date);

        if (data.hasData === false || data.total == null) {
            setChartState('popup-electric-today-chart', 'popup-electric-today-error', true,
                'Incomplete electricity data for the selected period');
            setText('popup-electric-today-total', '--');
            return;
        }
        setChartState('popup-electric-today-chart', 'popup-electric-today-error', false);
        charts.renderToday({
            labels: data.labels || [],
            series: data.series || [],
            isLargePresentation: isLargePresentation()
        });
        setText(
            'popup-electric-today-total',
            (data.dataStatus === 'estimated' ? '\u2248 ' : '') + formatEnergy(data.total, { locale: getDisplayLocale() })
        );
    }

    async function loadMonthConsumption(period) {
        const data = await api.consumption.month(period.yearMonth);

        if (
            data.dataStatus === 'incomplete' ||
            data.dataStatus === 'empty' ||
            data.dataStatus === 'error' ||
            data.hasData === false ||
            data.total == null
        ) {
            const messageKey = data.dataStatus === 'incomplete'
                ? 'Incomplete electricity data for the selected period'
                : data.dataStatus === 'error'
                  ? 'Unable to load electricity data'
                  : 'No electricity data available for this month';
            setChartState(
                'popup-electric-month-chart',
                'popup-electric-month-error',
                true,
                messageKey
            );
            setText('popup-electric-month-total', '--');
            return;
        }

        setChartState('popup-electric-month-chart', 'popup-electric-month-error', false);
        charts.renderMonth({
            labels: data.labels || [],
            series: data.series || [],
            isLargePresentation: isLargePresentation()
        });
        setText(
            'popup-electric-month-total',
            (data.dataStatus === 'estimated' ? '\u2248 ' : '') + formatEnergy(data.total, { locale: getDisplayLocale() })
        );
    }

    async function refresh() {
        const period = getCurrentPeriod();
        updatePeriodLabels(period);

        const results = await Promise.allSettled([
            loadTodayConsumption(period),
            loadMonthConsumption(period)
        ]);

        if (results[0].status === 'rejected') {
            console.error('Failed to refresh Electric Today Pop Up', results[0].reason);
            setChartState('popup-electric-today-chart', 'popup-electric-today-error', true);
            setText('popup-electric-today-total', '--');
        }

        if (results[1].status === 'rejected') {
            console.error('Failed to refresh Electric Month Pop Up', results[1].reason);
            setChartState(
                'popup-electric-month-chart',
                'popup-electric-month-error',
                true,
                'Unable to load electricity data'
            );
            setText('popup-electric-month-total', '--');
        }
    }

    const dataPoller = createPoller(refresh, {
        intervalMs,
        runImmediately: true,
        onError: (error) => console.error('Failed to refresh Electric Pop Up', error)
    });
    const clockPoller = createPoller(updateClock, {
        intervalMs: 1000,
        runImmediately: true
    });

    function start() {
        if (started) return;
        started = true;

        dataPoller.start();
        clockPoller.start();
        const handlePageLifecycle = () => stop();
        window.addEventListener('pagehide', handlePageLifecycle, { once: true });
        window.addEventListener('beforeunload', handlePageLifecycle, { once: true });
        window.addEventListener('app-language-change', handleLanguageChange);
        removePageLifecycle = () => {
            window.removeEventListener('pagehide', handlePageLifecycle);
            window.removeEventListener('beforeunload', handlePageLifecycle);
            window.removeEventListener('app-language-change', handleLanguageChange);
        };
    }

    function stop() {
        if (!started) return;
        started = false;
        removePageLifecycle?.();
        removePageLifecycle = null;
        dataPoller.stop();
        clockPoller.stop();
        charts.destroyAll();
    }

    return {
        refresh,
        start,
        stop
    };
}

onReady(() => {
    createElectricityPopupPage().start();
});
