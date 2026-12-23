export function toQueryString(params = {}) {
    const searchParams = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
        if (value === undefined || value === null || value === '') return;
        const normalized = Array.isArray(value)
            ? value.filter((item) => item !== undefined && item !== null && item !== '').join(',')
            : String(value);
        if (normalized !== '') searchParams.set(key, normalized);
    });
    return searchParams.toString();
}

export function withQuery(path, params = {}) {
    const query = toQueryString(params);
    return query ? `${path}?${query}` : path;
}
