import { createApiClient } from '../../core/api-client.js';

export function createElectricityApiClient(clientOrOptions) {
    const client =
        clientOrOptions && typeof clientOrOptions.get === 'function'
            ? clientOrOptions
            : createApiClient({
                  baseUrl: '/electricity/api',
                  ...clientOrOptions
              });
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

    return {
        consumption: {
            month: (yearMonth) =>
                client.get(withQuery('/consumption/month', { yearMonth })),
            today: (date) => client.get(withQuery('/consumption/today', { date }))
        },
        kpis: {
            costSummary: ({ location, date, from, to, exclude }) =>
                client.get(withQuery('/kpis/cost-summary', { location, date, from, to, exclude })),
            hourlyBreakdown: ({ location, date, compareDate }) =>
                client.get(withQuery('/kpis/hourly-breakdown', { location, date, compareDate })),
            monthlyBreakdown: ({ location, yearMonth }) =>
                client.get(withQuery('/kpis/monthly-breakdown', { location, yearMonth })),
            yearlyCost: ({ location, year }) =>
                client.get(withQuery('/kpis/yearly-cost', { location, year }))
        },
        meters: {
            list: (location) => client.get(withQuery('/meters', { location })),
            locations: () => client.get('/meters/locations'),
            parameters: (location) =>
                client.get(withQuery('/meters/parameters', { location })),
            history: (params = {}) => client.get(withQuery('/meters/history', params))
        },
        reports: {
            locationsSummary: ({ month, year }) =>
                client.get(withQuery('/reports/locations-summary', { month, year })),
            meterHistory: (params) => client.get(withQuery('/reports/meter-history', params)),
            evnHistory: (params) => client.get(withQuery('/reports/evn-history', params))
        },
        evn: {
            latestEnergy: () => client.get('/evn/latest-energy')
        }
    };
}
