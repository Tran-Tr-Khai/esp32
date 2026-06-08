import { createApiClient } from '../../core/api-client.js';

export function createElectricityApiClient(clientOrOptions) {
    const client =
        clientOrOptions && typeof clientOrOptions.get === 'function'
            ? clientOrOptions
            : createApiClient({
                  baseUrl: '/api/electricity/consumption',
                  ...clientOrOptions
              });

    return {
        getMonth: (yearMonth) => client.get(`/month?yearMonth=${encodeURIComponent(yearMonth)}`),
        getToday: (date) => client.get(`/today?date=${encodeURIComponent(date)}`)
    };
}
