export function normalizeMaterialValue(value) {
    return String(value || '')
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLocaleUpperCase('vi')
        .replace(/[^A-Z0-9]/g, '');
}

export function splitCompositeIdentifiers(value) {
    const source = String(value || '')
        .trim()
        .replace(/^(?:[-–—]\s*)+/, '')
        .trim();
    const segments = source
        .split(/\s+[-–—]\s+|\s*\/\s*/)
        .map((segment) => segment.trim())
        .filter(Boolean);
    return segments.length > 1 ? segments : source ? [source] : [];
}

export function expandRepairPart(part) {
    if (part.item_id != null) return [part];
    const names = splitCompositeIdentifiers(part.part_name);
    const codes = splitCompositeIdentifiers(part.part_code);
    const componentCount = Math.max(names.length, codes.length);
    if (componentCount < 2) return [part];

    const namesMatchCodes = names.length === codes.length;
    return Array.from({ length: componentCount }, (_, index) => ({
        ...part,
        part_name: namesMatchCodes || names.length === componentCount ? names[index] : codes[index],
        part_code: namesMatchCodes || codes.length === componentCount ? codes[index] : '',
        item_id: null
    }));
}
