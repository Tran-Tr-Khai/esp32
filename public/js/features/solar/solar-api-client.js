import { createApiClient } from '../../core/api-client.js';

function toQueryString(params) {
    const filtered = Object.entries(params).filter(
        ([, value]) => value !== undefined && value !== null && value !== ''
    );
    return new URLSearchParams(filtered).toString();
}

function withQuery(path, params = {}) {
    const query = toQueryString(params);
    return query ? `${path}?${query}` : path;
}

export function createSolarApiClient(clientOrOptions) {
    const client =
        clientOrOptions && typeof clientOrOptions.get === 'function'
            ? clientOrOptions
            : createApiClient({
                  baseUrl: '/solar/api',
                  ...clientOrOptions
              });

    return {
        getDailyKpi: (date) => client.get(withQuery('/kpis/daily', { date })),
        getMonthlyKpi: (year, month) => client.get(withQuery('/kpis/monthly', { year, month })),
        getYearlyKpi: (year) => client.get(withQuery('/kpis/yearly', { year })),
        getPowerChart: (date) => client.get(withQuery('/charts/power', { date })),
        getProductionChart: ({ mode = 'daily', year, month } = {}) =>
            client.get(withQuery('/charts/production', { mode, year, month })),
        getTodayGeneration: (date) => client.get(withQuery('/charts/generation/today', { date })),
        getMonthlyGeneration: (yearMonth) =>
            client.get(withQuery('/charts/generation/month', { yearMonth })),
        getLatestSolarPower: () => client.get('/power/latest')
    };
}
