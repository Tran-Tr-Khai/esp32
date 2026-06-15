export class ApiError extends Error {
    constructor(message, { status = 0, url = '', body = null, cause } = {}) {
        super(message, { cause });
        this.name = 'ApiError';
        this.status = status;
        this.url = url;
        this.body = body;
    }
}

export function createApiClient({ baseUrl = '', fetchImpl = globalThis.fetch } = {}) {
    if (typeof fetchImpl !== 'function') {
        throw new TypeError('A fetch implementation is required');
    }

    async function request(path, options = {}) {
        const url = `${baseUrl}${path}`;
        let response;

        try {
            response = await fetchImpl(url, {
                ...options,
                headers: {
                    Accept: 'application/json',
                    ...options.headers
                }
            });
        } catch (cause) {
            throw new ApiError(`Network request failed for ${url}`, { url, cause });
        }

        const body = await parseResponseBody(response);
        if (!response.ok) {
            const message =
                body?.error || body?.message || `Request failed with status ${response.status}`;
            throw new ApiError(message, {
                status: response.status,
                url,
                body
            });
        }

        return body;
    }

    return {
        delete: (path, options) => request(path, { ...options, method: 'DELETE' }),
        get: (path, options) => request(path, { ...options, method: 'GET' }),
        patch: (path, body, options) => requestWithJsonBody(request, 'PATCH', path, body, options),
        post: (path, body, options) => requestWithJsonBody(request, 'POST', path, body, options),
        put: (path, body, options) => requestWithJsonBody(request, 'PUT', path, body, options),
        request
    };
}

async function parseResponseBody(response) {
    if (response.status === 204) {
        return null;
    }

    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
        return response.json();
    }

    const text = await response.text();
    return text || null;
}

function requestWithJsonBody(request, method, path, body, options = {}) {
    return request(path, {
        ...options,
        method,
        headers: {
            'Content-Type': 'application/json',
            ...options.headers
        },
        body: JSON.stringify(body)
    });
}
