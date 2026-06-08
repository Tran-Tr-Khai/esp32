import { createApiClient } from '../../core/api-client.js';

export function createSolarApiClient(clientOrOptions) {
    const client =
        clientOrOptions && typeof clientOrOptions.get === 'function'
            ? clientOrOptions
            : createApiClient({
                  baseUrl: '/api/solar',
                  ...clientOrOptions
              });

    return {
        getGenerationMonth: (yearMonth) =>
            client.get(`/generation/month?yearMonth=${encodeURIComponent(yearMonth)}`),
        getGenerationToday: (date) =>
            client.get(`/generation/today?date=${encodeURIComponent(date)}`)
    };
}
