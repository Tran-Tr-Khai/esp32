const PAGE_SIZE = 20;

export function paginate(
    items,
    { page, path, query = {}, label, pageSize = PAGE_SIZE, pageKey = 'page', hash = '' }
) {
    const total = items.length;
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const requestedPage = Number.parseInt(page, 10);
    const current = Number.isFinite(requestedPage)
        ? Math.min(pages, Math.max(1, requestedPage))
        : 1;
    const params = new URLSearchParams(query);
    const urlFor = (number) => {
        const search = new URLSearchParams(params);
        search.set(pageKey, String(number));
        return `${path}?${search}${hash}`;
    };

    const visible = [...new Set([1, 2, 3, current - 1, current, current + 1, pages])]
        .filter((number) => number >= 1 && number <= pages)
        .sort((a, b) => a - b);
    const links = [];
    for (let index = 0; index < visible.length; index += 1) {
        const number = visible[index];
        const previous = visible[index - 1];
        if (previous && number - previous === 2) {
            links.push({ number: previous + 1, url: urlFor(previous + 1) });
        } else if (previous && number - previous > 2) {
            links.push({ gap: true });
        }
        links.push({ number, url: urlFor(number), current: number === current });
    }

    return {
        rows: items.slice((current - 1) * pageSize, current * pageSize),
        pagination: {
            show: pages > 1,
            label,
            total,
            page: current,
            pages,
            links,
            previousUrl: current > 1 ? urlFor(current - 1) : null,
            nextUrl: current < pages ? urlFor(current + 1) : null
        }
    };
}
