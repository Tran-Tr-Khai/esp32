import { createApiClient } from '../../core/api-client.js';

export function createElectricityApiClient(
    client = createApiClient({ baseUrl: '/powermeter/api/electricity/consumption' })
) {
    return {
        getMonth: (yearMonth) => client.get(`/month?yearMonth=${encodeURIComponent(yearMonth)}`),
        getToday: (date) => client.get(`/today?date=${encodeURIComponent(date)}`)
    };
}
