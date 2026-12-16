import { createDomainError } from './domain-error.js';
import { isValidIsoDate } from './date-utils.js';
import {
    withPartCatalog,
    insertPartItem,
    syncGooglePartItems,
    updatePartItem
} from '../../models/erpmro/part.model.js';

const clean = (value) =>
    String(value ?? '')
        .trim()
        .replace(/\s+/g, ' ');
const scopes = new Set(['MRO', 'WS1', 'WS2', 'WS3', 'WS4']);
const trackedPartFields = [
    'name',
    'scope',
    'model',
    'supplier',
    'purchase_place',
    'purchase_price',
    'purchase_date',
    'stock_quantity',
    'unit',
    'storage_location',
    'note'
];

function samePartValue(field, left, right) {
    if (['purchase_price', 'stock_quantity'].includes(field)) {
        const leftValue = left == null ? null : Number(left);
        const rightValue = right == null ? null : Number(right);
        return leftValue === rightValue;
    }
    return clean(left) === clean(right);
}

export function validatePart(input) {
    const name = clean(input.name);
    const scope = clean(input.scope).toUpperCase();
    const stockText = clean(input.stock_quantity);
    const stockQuantity = stockText === '' ? null : Number(stockText.replace(',', '.'));
    const purchasePriceText = clean(input.purchase_price);
    const purchasePrice =
        purchasePriceText === '' ? null : Number(purchasePriceText.replace(',', '.'));
    const purchaseDate = clean(input.purchase_date);
    if (!name || name.length > 200) throw createDomainError('Tên vật tư cần từ 1 đến 200 ký tự.');
    if (!scopes.has(scope)) throw createDomainError('Chọn phạm vi MRO hoặc workshop hợp lệ.');
    if (stockQuantity !== null && (!Number.isFinite(stockQuantity) || stockQuantity < 0))
        throw createDomainError('Số tồn phải là số không âm.');
    if (purchasePrice !== null && (!Number.isFinite(purchasePrice) || purchasePrice < 0))
        throw createDomainError('Giá mua phải là số không âm.');
    if (purchaseDate && !isValidIsoDate(purchaseDate))
        throw createDomainError('Ngày mua không hợp lệ.');
    return {
        name,
        scope,
        model: clean(input.model),
        supplier: clean(input.supplier),
        purchase_place: clean(input.purchase_place).slice(0, 200),
        purchase_price: purchasePrice,
        purchase_date: purchaseDate || null,
        unit: clean(input.unit) || 'cái',
        stock_quantity: stockQuantity,
        storage_location: clean(input.storage_location),
        note: clean(input.note)
    };
}

export async function createPart(input) {
    const part = validatePart(input);
    return withPartCatalog(async (client, items) => {
        assertUniquePart(part, items);
        return insertPartItem(part, client);
    });
}

function assertUniquePart(part, items) {
    const key = partIdentity(part);
    if (items.some((item) => item.id !== part.id && partIdentity(item) === key))
        throw createDomainError('Vật tư cùng tên và model đã tồn tại trong phạm vi này.', 409);
}

export async function updatePart(id, input) {
    const draft = validatePart(input);
    return withPartCatalog(async (client, items) => {
        const existing = items.find((item) => String(item.id) === String(id) && item.is_active);
        if (!existing) throw createDomainError('Không tìm thấy vật tư.', 404);
        const next = { ...existing, ...draft };
        if (partIdentity(next) !== partIdentity(existing)) assertUniquePart(next, items);
        const stockChanged = !samePartValue(
            'stock_quantity',
            existing.stock_quantity,
            draft.stock_quantity
        );
        const stockConfirmed =
            draft.stock_quantity != null &&
            (stockChanged || String(input.confirm_stock || '') === '1');
        const changed =
            trackedPartFields.some(
                (field) => !samePartValue(field, existing[field], draft[field])
            ) || stockConfirmed;
        const now = new Date().toISOString();
        const googleFieldsUnchanged = [
            'name',
            'scope',
            'model',
            'supplier',
            'stock_quantity',
            'unit',
            'storage_location',
            'note'
        ].every((field) => {
            if (field === 'stock_quantity') {
                const oldValue = existing[field] == null ? null : Number(existing[field]);
                const newValue = draft[field] == null ? null : Number(draft[field]);
                return oldValue === newValue;
            }
            return clean(existing[field]) === clean(draft[field]);
        });
        const item = {
            ...existing,
            ...draft,
            id: existing.id,
            updated_at: changed ? now : existing.updated_at,
            stock_confirmed_at: stockConfirmed ? now : existing.stock_confirmed_at || null,
            source:
                googleSheetSources.has(existing.source) && googleFieldsUnchanged
                    ? existing.source
                    : 'manual_override'
        };
        return updatePartItem(item.id, item, client);
    });
}

const googleSheetSources = new Set(['sheet_import', 'google_sheet', 'excel_import']);

// Source location is used to verify where a part came from, but changes to
// provenance metadata alone should not make an unchanged part look editable.
const googlePartComparableFields = [
    'name',
    'scope',
    'model',
    'supplier',
    'stock_quantity',
    'unit',
    'storage_location',
    'note',
    'machine_hint',
    'usage_source',
    'stock_source'
];

function sameGooglePartSource(existing, row) {
    return googlePartComparableFields.every((field) => {
        if (field === 'stock_quantity') {
            const oldValue = existing[field] == null ? null : Number(existing[field]);
            const newValue = row[field] == null ? null : Number(row[field]);
            return oldValue === newValue;
        }
        return clean(existing[field]) === clean(row[field]);
    });
}

function modelIdentity(item) {
    const scope = item.source_scope || item.scope || 'MRO';
    return JSON.stringify([scope, clean(item.model).normalize().toLowerCase()]);
}

function partIdentity(item) {
    return JSON.stringify([modelIdentity(item), clean(item.name).normalize().toLowerCase()]);
}

function indexByIdentity(items) {
    const index = new Map();
    for (const item of items) {
        const key = partIdentity(item);
        if (!index.has(key)) index.set(key, []);
        index.get(key).push(item);
    }
    return index;
}

export function previewGooglePartSync(rows, existingItems = []) {
    const catalog = indexByIdentity(existingItems);
    const incoming = indexByIdentity(rows);
    // A missing name with the same model may be a rename, not a new part.
    const missingModels = new Set(
        existingItems
            .filter((item) => clean(item.model) && !incoming.has(partIdentity(item)))
            .map(modelIdentity)
    );
    const previewRows = rows.map((row) => {
        const key = partIdentity(row);
        const matches = catalog.get(key) || [];
        const ambiguous = matches.length > 1 || incoming.get(key).length > 1;
        const existing = matches[0];
        const sameSource =
            existing &&
            existing.is_active !== false &&
            googleSheetSources.has(existing.source) &&
            (!existing.source_gid || Number(existing.source_gid) === Number(row.source_gid));
        let issue = null;
        if (ambiguous) issue = 'Vật tư trùng tên/model, cần đối soát';
        else if (!existing && missingModels.has(modelIdentity(row)))
            issue = 'Có thể vật tư đã đổi tên, cần đối soát';
        else if (existing && !sameSource)
            issue = 'Vật tư đã chỉnh thủ công, ngừng dùng hoặc khác nguồn';
        const action = issue
            ? 'review'
            : !existing
              ? 'create'
              : sameGooglePartSource(existing, row)
                ? 'unchanged'
                : 'update';
        return {
            ...row,
            id: existing?.id,
            issue,
            action
        };
    });
    const byScope = [...scopes].map((scope) => ({
        scope,
        total: previewRows.filter((row) => row.scope === scope).length,
        create: previewRows.filter((row) => row.scope === scope && row.action === 'create').length,
        update: previewRows.filter((row) => row.scope === scope && row.action === 'update').length,
        review: previewRows.filter((row) => row.scope === scope && row.action === 'review').length,
        unchanged: previewRows.filter((row) => row.scope === scope && row.action === 'unchanged')
            .length
    }));
    return {
        rows: previewRows,
        byScope,
        total: previewRows.length,
        create: previewRows.filter((row) => row.action === 'create').length,
        update: previewRows.filter((row) => row.action === 'update').length,
        review: previewRows.filter((row) => row.action === 'review').length,
        unchanged: previewRows.filter((row) => row.action === 'unchanged').length
    };
}

export async function syncGoogleParts(rows) {
    return withPartCatalog(async (client, items) => {
        const preview = previewGooglePartSync(rows, items);
        await syncGooglePartItems(client, preview.rows);
        const { create, update, review, unchanged } = preview;
        return { create, update, review, unchanged };
    });
}
