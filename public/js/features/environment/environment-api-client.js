import { createApiClient } from '../../core/api-client.js';

export function createEnvironmentApiClient(clientOrOptions) {
    const client =
        clientOrOptions && typeof clientOrOptions.get === 'function'
            ? clientOrOptions
            : createApiClient({
                  baseUrl: '/environment/api',
                  ...clientOrOptions
              });

    function toQueryString(params) {
        const filtered = Object.entries(params).filter(
            ([, value]) => value !== undefined && value !== null && value !== ''
        );
        return new URLSearchParams(Object.fromEntries(filtered)).toString();
    }

    return {
        exportExcel: ({ factory, location, sensor_id, time }) =>
            `/environment/api/export-excel?${toQueryString({ factory, location, sensor_id, time })}`,
        getChartData: ({ factory, time }) =>
            client.get(`/chart-data?${toQueryString({ factory, time })}`),
        getDailyAverageChartData: ({ factory, time }) =>
            client.get(`/chart-data-daily-average?${toQueryString({ factory, time })}`),
        getFactoryStatus: () => client.get('/factory-status'),
        getFilter: ({ factory, location, sensor_id, time, page }) =>
            client.get(`/filter?${toQueryString({ factory, location, sensor_id, time, page })}`),
        getSearch: (factory) => client.get(`/search?${toQueryString({ factory })}`),
        getSensorData: (id, time) =>
            client.get(`/sensor-data/${encodeURIComponent(id)}?${toQueryString({ time })}`),
        getSensorLastData: (time) => client.get(`/sensor-last-data?${toQueryString({ time })}`),
        getWeather: () => client.get('/weather')
    };
}
