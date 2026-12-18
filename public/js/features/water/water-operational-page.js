import '../../charts/universal-dashboard.js';
import { WATER_API, WATER_OPERATIONAL } from './config.js';
import { WaterMonitor } from './water-monitor.js';
import { setupDiagramViewport } from '../../core/diagram-viewport.js';

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        const cleanupDiagramViewport = setupDiagramViewport({
            wrapper: document.getElementById('diagram-wrapper'),
            content: document.getElementById('power-diagram-svg'),
            scrollbar: document.getElementById('water-diagram-scrollbar'),
            spacer: document.querySelector('#water-diagram-scrollbar > div'),
            minWidth: 800,
            resizeContentOnSidebarToggle: true
        });
        window.addEventListener('pagehide', cleanupDiagramViewport, { once: true });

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
