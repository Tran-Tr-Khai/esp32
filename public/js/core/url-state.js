// Each page owns only its filter keys. Preserve other parameters and the hash.
export function pushFilters(values) {
    const url = new URL(window.location.href);
    for (const [key, value] of Object.entries(values)) {
        if (value == null || value === '') url.searchParams.delete(key);
        else url.searchParams.set(key, String(value));
    }
    if (url.href !== window.location.href) history.pushState(history.state, '', url);
}

export function readFilters() {
    const params = new URLSearchParams(window.location.search);
    return {
        list(key) {
            return params.get(key)?.split(',').filter(Boolean) ?? [];
        },
        time(key, fallback) {
            const value = params.get(key);
            return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : fallback;
        },
        choice(key, options, fallback) {
            const value = params.get(key);
            return options.includes(value) ? value : fallback;
        },
        date(key, fallback) {
            const value = params.get(key);
            if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return fallback;
            const date = new Date(value + 'T00:00:00Z');
            return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value) ? value : fallback;
        },
        select(key, element, fallback) {
            if (!element) return fallback;
            const value = params.get(key);
            const option = [...element.options].find(({ value: v }) =>
                v === value || (key === 'month' && Number(v) === Number(value))
            );
            element.value = option?.value ?? String(fallback);
            return element.value;
        }
    };
}

export function bindFilters(restore) {
    const apply = () => restore(readFilters());
    window.addEventListener('popstate', apply);
    return apply();
}
