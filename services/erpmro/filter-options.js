export function searchSuggestions(rows, valuesFor) {
    const suggestions = new Map();
    for (const row of rows) {
        for (const raw of valuesFor(row)) {
            const value = String(raw ?? '').trim();
            if (value && value !== '—') suggestions.set(value.toLocaleLowerCase('vi'), value);
        }
    }
    return [...suggestions.values()].sort((a, b) =>
        a.localeCompare(b, 'vi', { numeric: true, sensitivity: 'base' })
    );
}

export function listFilterOptions(rows, idKey, nameKey) {
    const options = new Map();
    for (const row of rows) {
        const id = row[idKey];
        if (id == null || options.has(String(id))) continue;
        options.set(String(id), { id, name: row[nameKey] });
    }
    return [...options.values()].sort((left, right) =>
        left.name.localeCompare(right.name, 'vi', {
            numeric: true,
            sensitivity: 'base'
        })
    );
}

export function selectFilterValue(value, options) {
    const selected = String(value || '');
    return options.some((option) => String(option.id) === selected) ? selected : '';
}
