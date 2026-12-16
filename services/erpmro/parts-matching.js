import { normalizeMaterialValue } from './repair-part-utils.js';

const identifierFields = ['code', 'model', 'manufacturer_part_no'];

export function addInventoryItemToIndexes(indexes, item) {
    if (item.id != null) indexes.byId.set(String(item.id), item);
    for (const value of identifierFields) addIndexValue(indexes.byIdentifier, item[value], item);
    addIndexValue(indexes.byName, item.name, item);
}

export function buildInventoryIndexes(items = []) {
    const indexes = {
        byId: new Map(),
        byIdentifier: new Map(),
        byName: new Map()
    };
    for (const item of items) addInventoryItemToIndexes(indexes, item);
    return indexes;
}

export function findInventoryItemById(id, indexes) {
    return id == null ? null : indexes.byId.get(String(id)) || null;
}

export function selectInventoryItem(items, preferredScopes) {
    if (!items.length) return null;
    if (items.length === 1) return items[0];

    const matchesScope =
        preferredScopes instanceof Set
            ? (item) => preferredScopes.has(item.source_scope || item.scope)
            : (item) =>
                  preferredScopes != null && (item.source_scope || item.scope) === preferredScopes;
    const scopedItems = items.filter(matchesScope);
    if (scopedItems.length === 1) return scopedItems[0];

    const centralItems = items.filter((item) => (item.source_scope || item.scope) === 'MRO');
    return centralItems.length === 1 ? centralItems[0] : null;
}

export function findInventoryItemByIdentifier(value, indexes, preferredScopes) {
    const key = normalizeMaterialValue(value);
    if (!key) return null;

    const exactMatch = selectInventoryItem(indexes.byIdentifier.get(key) || [], preferredScopes);
    if (exactMatch || key.length < 6) return exactMatch;

    const prefixMatches = [];
    for (const [identifier, items] of indexes.byIdentifier) {
        if (identifier.startsWith(key)) prefixMatches.push(...items);
    }
    const uniqueMatches = [
        ...new Map(prefixMatches.map((item) => [String(item.id), item])).values()
    ];
    return selectInventoryItem(uniqueMatches, preferredScopes);
}

export function findInventoryItemByName(value, indexes, preferredScopes) {
    const key = normalizeMaterialValue(value);
    if (!key) return null;
    return selectInventoryItem(indexes.byName.get(key) || [], preferredScopes);
}

function addIndexValue(index, value, item) {
    const key = normalizeMaterialValue(value);
    if (!key) return;
    const items = index.get(key) || [];
    if (!items.some((candidate) => String(candidate.id) === String(item.id))) items.push(item);
    index.set(key, items);
}
