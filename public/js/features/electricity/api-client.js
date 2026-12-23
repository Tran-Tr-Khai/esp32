import { createApiClient } from '../../core/api-client.js';
import { withQuery } from '../../core/query-params.js';

const EVN_LOCATIONS = new Set(['evn', 'evn (electricity company)']);

export function getElectricitySourceForLocation(location) {
    const normalized = String(location || '').trim().replace(/\s+/g, ' ').toLowerCase();
    return EVN_LOCATIONS.has(normalized) ? 'evn' : 'iot';
}

function sourceForLocation(location, source) {
    if (source === 'evn' || source === 'iot') return source;
    return getElectricitySourceForLocation(location);
}

export function createElectricityApiClient(clientOrOptions) {
    const client =
        clientOrOptions && typeof clientOrOptions.get === 'function'
            ? clientOrOptions
            : createApiClient({
                  baseUrl: '/electricity/api',
                  ...clientOrOptions
              });
    return {
        consumption: {
            year: (year) => client.get(withQuery('/consumption/year', { year })),
            month: (yearMonth) => client.get(withQuery('/consumption/month', { yearMonth })),
            today: (date) => client.get(withQuery('/consumption/today', { date }))
        },
        kpis: {
            costSummary: ({ location, source, date, from, to, exclude }) =>
                client.get(withQuery('/kpis/cost-summary', {
                    location,
                    source: sourceForLocation(location, source),
                    date,
                    from,
                    to,
                    exclude
                })),
            hourlyBreakdown: ({ location, source, date, compareDate }) =>
                client.get(withQuery('/kpis/hourly-breakdown', {
                    location,
                    source: sourceForLocation(location, source),
                    date,
                    compareDate
                })),
            monthlyBreakdown: ({ location, source, yearMonth }) =>
                client.get(withQuery('/kpis/monthly-breakdown', {
                    location,
                    source: sourceForLocation(location, source),
                    yearMonth
                })),
            yearlyCost: ({ location, source, year }) =>
                client.get(withQuery('/kpis/yearly-cost', {
                    location,
                    source: sourceForLocation(location, source),
                    year
                }))
        },
        meters: {
            list: (location) => client.get(withQuery('/meters', { location })),
            locations: () => client.get('/meters/locations'),
            parameters: (location, source) => client.get(withQuery('/meters/parameters', {
                location,
                source: sourceForLocation(location, source)
            })),
            history: (params = {}) => client.get(withQuery('/meters/history', {
                ...params,
                source: sourceForLocation(params.location || params.pm_location, params.source)
            }))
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
