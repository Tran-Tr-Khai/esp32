import { createApiClient } from '../../core/api-client.js';

export function createSolarApiClient(client = createApiClient({ baseUrl: '/api/sol' })) {
    return {
        getDaily: (date) => client.get(`/daily?date=${encodeURIComponent(date)}`),
        getDailyGeneration: ({ year, month }) =>
            client.get(
                `/daily-generation?year=${encodeURIComponent(year)}&month=${encodeURIComponent(month)}`
            ),
        getHourlyGeneration: (date) =>
            client.get(`/hourly-generation?date=${encodeURIComponent(date)}`)
    };
}
