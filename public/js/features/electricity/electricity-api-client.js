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
        const filtered = Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== '');
        return new URLSearchParams(Object.fromEntries(filtered)).toString();
    }

    return {
        getConsumptionMonth: (yearMonth) =>
            client.get(`/consumption/month?${toQueryString({ yearMonth })}`),
        getConsumptionToday: (date) =>
            client.get(`/consumption/today?${toQueryString({ date })}`),
        getKpiCostSummary: ({ location, date, from, to, exclude }) =>
            client.get(
                `/kpi/cost_summary?${toQueryString({ location, date, from, to, exclude })}`
            ),
        getKpiHourlyBreakdown: ({ location, date, compareDate }) =>
            client.get(
                `/kpi/hourly_breakdown?${toQueryString({ location, date, compareDate })}`
            ),
        getKpiMonthlyDailyBreakdown: ({ location, yearMonth }) =>
            client.get(
                `/kpi/monthly_daily_breakdown?${toQueryString({ location, yearMonth })}`
            ),
        getKpiYearlyCostHistory: ({ location, year }) =>
            client.get(`/kpi/yearly_cost_history?${toQueryString({ location, year })}`),
        getPmDevices: (location) =>
            client.get(`/pm_devices?${toQueryString({ location })}`),
        getPmHistory: ({ pm_id, pm_location, location, param, from, to, granularity, interval }) =>
            client.get(
                `/history?${toQueryString({
                    pm_id,
                    pm_location,
                    location,
                    param,
                    from,
                    to,
                    granularity,
                    interval
                })}`
            ),
        getPmLocations: () => client.get('/pm_locations'),
        getPmParams: (location) => client.get(`/pm_params?${toQueryString({ location })}`),
        getReportAllLocationsSummary: ({ month, year }) =>
            client.get(`/report/all_locations_summary?${toQueryString({ month, year })}`),
        getReportDetailedHistory: (params) =>
            client.get(`/report/detailed_history?${toQueryString(params)}`),
        getReportEvnHistory: (params) => client.get(`/report/evn_history?${toQueryString(params)}`),
        getSolarLatestPower: () => client.get('/solar/latest-power'),
        getPowermeterData: () => client.get('/powermeter_data')
    };
}
