import axios from 'axios';

export class EnvironmentCollectorError extends Error {
    constructor(message, cause) {
        super(message, { cause });
        this.name = 'EnvironmentCollectorError';
    }
}

function collectorBaseUrl() {
    const value = process.env.ENVIRONMENT_COLLECTOR_URL || process.env.PYTHON_API_URL || 'http://localhost:5001';

    try {
        return new URL(value);
    } catch (error) {
        throw new EnvironmentCollectorError('ENVIRONMENT_COLLECTOR_URL is invalid', error);
    }
}

function collectorUrl(pathname, protocol) {
    const url = collectorBaseUrl();
    url.protocol = protocol;
    url.pathname = pathname;
    url.search = '';
    url.hash = '';
    return url.toString();
}

function isEnvironmentSnapshot(value) {
    return value && typeof value === 'object' && !Array.isArray(value)
        && value.environment_states && typeof value.environment_states === 'object'
        && !Array.isArray(value.environment_states);
}

export function getEnvironmentRealtimeUrl() {
    const protocol = collectorBaseUrl().protocol === 'https:' ? 'wss:' : 'ws:';
    return collectorUrl('/ws/environment', protocol);
}

export async function getEnvironmentSnapshot() {
    try {
        const response = await axios.get(collectorUrl('/environment', collectorBaseUrl().protocol), {
            timeout: 5_000
        });

        if (!isEnvironmentSnapshot(response.data)) {
            throw new EnvironmentCollectorError('Environment collector returned an invalid snapshot');
        }

        return response.data;
    } catch (error) {
        if (error instanceof EnvironmentCollectorError) throw error;
        throw new EnvironmentCollectorError('Environment collector is unavailable', error);
    }
}
