import { createApiClient } from '../../core/api-client.js';

export function createSolarApiClient(clientOrOptions) {
    const client =
        clientOrOptions && typeof clientOrOptions.get === 'function'
            ? clientOrOptions
            : createApiClient({
                  baseUrl: '/solar/api',
                  ...clientOrOptions
              });

    return {
        getBarChart: ({ mode = 'daily', year, month } = {}) => {
            const params = new URLSearchParams({ mode });

            if (year !== undefined && year !== null) {
                params.set('year', year);
            }

            if (month !== undefined && month !== null) {
                params.set('month', month);
            }

            return client.get(`/bar-chart?${params.toString()}`);
        },
        getChart5Min: (date) => client.get(`/chart-5min?date=${encodeURIComponent(date)}`),
        getDailyKpi: (date) => client.get(`/daily?date=${encodeURIComponent(date)}`),
        getGenerationMonth: (yearMonth) =>
            client.get(`/generation/month?yearMonth=${encodeURIComponent(yearMonth)}`),
        getGenerationToday: (date) =>
            client.get(`/generation/today?date=${encodeURIComponent(date)}`),
        getLatestPower: () => client.get('/latest-power'),
        getMonthlyKpi: (year, month) =>
            client.get(`/monthly?year=${encodeURIComponent(year)}&month=${encodeURIComponent(month)}`),
        getYearlyKpi: (year) => client.get(`/yearly?year=${encodeURIComponent(year)}`)
    };
}
