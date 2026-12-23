import '../../charts/universal-dashboard.js';
import { WATER_API, WATER_OPERATIONAL } from './config.js';
import { WaterMonitor } from './water-monitor.js';
import { bindFilters, pushFilters } from '../../core/url-state.js';

function bindWaterFilters(dashboard) {
    const location = dashboard.getEl('locationSelect');
    const fallback = location.value;
    const today = dashboard.getLocalDateStr();
    return bindFilters((url) => {
        url.select('location', location, fallback);
        const from = url.date('from', today);
        const to = url.date('to', today);
        const valid = from <= to && to <= today;
        const start = valid ? from : today;
        const end = valid ? to : today;
        const first = dashboard.getEl('fromInput');
        const last = dashboard.getEl('toInput');
        first._flatpickr?.set('maxDate', today);
        last._flatpickr?.set('minDate', null);
        first.value = start;
        last.value = end;
        first._flatpickr?.setDate(start, false);
        last._flatpickr?.setDate(end, false);
        first._flatpickr?.set('maxDate', end);
        last._flatpickr?.set('minDate', start);
        const excluded = url.list('exclude').filter((date) =>
            /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= start && date <= end
        );
        dashboard.exceptDates = new Set(excluded);
        dashboard.getEl('exceptInput')._flatpickr?.setDate(excluded, true);
        const requested = url.list('params');
        const boxes = [...dashboard.getEl('paramsMenu').querySelectorAll('.param-checkbox')];
        const selected = boxes.filter((box) => requested.includes(box.value));
        const unit = dashboard.paramMeta[selected[0]?.value]?.unit;
        for (const box of boxes) {
            box.disabled = false;
            box.checked = selected.length
                ? selected.includes(box) && dashboard.paramMeta[box.value]?.unit === unit
                : box.value === WATER_OPERATIONAL.defaults.param;
        }
        dashboard.handleParamChangeEvent();
        dashboard.updateDropdownLabel();
        return dashboard.updateChart();
    });
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        if (document.getElementById('water-timeseries-chart-wrapper')) {
            const waterDashboard = new window.UniversalDashboard({
                chartId: WATER_OPERATIONAL.chartId,
                api: {
                    locations: WATER_API.operational.locations,
                    params: WATER_API.operational.params,
                    history: WATER_API.operational.history
                },
                selectors: WATER_OPERATIONAL.selectors,
                queryParams: WATER_OPERATIONAL.queryParams,
                defaults: WATER_OPERATIONAL.defaults,
                hooks: {
                    bindFilters: bindWaterFilters,
                    saveFilters: pushFilters,
                    isDeviceRequired: () => false,
                    getGranularity: (params) => (params.includes('total') ? 'hourly' : 'raw'),
                    modifyChartOptions: (options) => ({
                        ...options,
                        legend: {
                            ...options.legend,
                            horizontalAlign: 'center',
                            offsetY: 8
                        }
                    })
                }
            });
            waterDashboard.init();
        }

        try {
            new WaterMonitor(
                WATER_OPERATIONAL.meters,
                WATER_OPERATIONAL.fields,
                WATER_OPERATIONAL.settings
            );
        } catch (error) {
            console.error('Failed to start water monitor:', error);
        }
    });
}
