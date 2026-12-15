const textCollator = new Intl.Collator('vi', {
    numeric: true,
    sensitivity: 'base'
});

export function compareSortValues(leftValue, rightValue, direction = 'asc') {
    const leftMissing = leftValue == null || leftValue === '';
    const rightMissing = rightValue == null || rightValue === '';
    if (leftMissing !== rightMissing) return leftMissing ? 1 : -1;
    if (leftMissing) return 0;

    const comparison =
        typeof leftValue === 'number' && typeof rightValue === 'number'
            ? leftValue - rightValue
            : textCollator.compare(String(leftValue), String(rightValue));
    return comparison * (direction === 'asc' ? 1 : -1);
}

export function sortRecords(rows, { key, direction = 'asc', valueFor, compareTieBreak = () => 0 }) {
    return [...rows].sort((left, right) => {
        const comparison = compareSortValues(valueFor(left, key), valueFor(right, key), direction);
        return comparison || compareTieBreak(left, right);
    });
}

export function buildSortHeaders({ columns, sort, direction, path, query = {} }) {
    return columns.map((column) => {
        const active = sort === column.key;
        const nextDirection = active ? (direction === 'asc' ? 'desc' : 'asc') : 'asc';
        const params = new URLSearchParams();
        for (const [key, value] of Object.entries(query)) {
            if (value !== undefined && value !== null && value !== '')
                params.set(key, String(value));
        }
        params.set('sort', column.key);
        params.set('dir', nextDirection);
        params.set('page', '1');
        return {
            ...column,
            url: `${path}?${params.toString()}`,
            active,
            ariaSort: active ? (direction === 'asc' ? 'ascending' : 'descending') : 'none',
            indicator: active ? (direction === 'asc' ? '▲' : '▼') : '↕'
        };
    });
}
