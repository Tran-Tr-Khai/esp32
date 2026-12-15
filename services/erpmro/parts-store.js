import { createDomainError } from './domain-error.js';
import { isValidIsoDate } from './date-utils.js';
import {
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
    const code = clean(input.code).toUpperCase();
    const name = clean(input.name);
    const scope = clean(input.scope).toUpperCase();
    const stockText = clean(input.stock_quantity);
    const stockQuantity = stockText === '' ? null : Number(stockText.replace(',', '.'));
    const purchasePriceText = clean(input.purchase_price);
    const purchasePrice =
        purchasePriceText === '' ? null : Number(purchasePriceText.replace(',', '.'));
    const purchaseDate = clean(input.purchase_date);
    if (!/^[A-Z0-9][A-Z0-9-]{1,79}$/.test(code))
        throw createDomainError('Mã vật tư cần 2–80 ký tự gồm chữ, số hoặc dấu gạch ngang.');
    if (!name || name.length > 200) throw createDomainError('Tên vật tư cần từ 1 đến 200 ký tự.');
    if (!scopes.has(scope)) throw createDomainError('Chọn phạm vi MRO hoặc workshop hợp lệ.');
    if (stockQuantity !== null && (!Number.isFinite(stockQuantity) || stockQuantity < 0))
        throw createDomainError('Số tồn phải là số không âm.');
    if (purchasePrice !== null && (!Number.isFinite(purchasePrice) || purchasePrice < 0))
        throw createDomainError('Giá mua phải là số không âm.');
    if (purchaseDate && !isValidIsoDate(purchaseDate))
        throw createDomainError('Ngày mua không hợp lệ.');
    return {
        code,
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

export async function createPart(input, existingItems) {
    const part = validatePart(input);
    if (existingItems.some((item) => item.code.toUpperCase() === part.code))
        throw createDomainError('Mã vật tư đã tồn tại.', 409);
    try {
        return await insertPartItem(part);
    } catch (error) {
        if (error.code === '23505') throw createDomainError('MÃ£ váº­t tÆ° Ä‘Ã£ tá»“n táº¡i.', 409);
        throw error;
    }
}

export async function updatePart(code, input, existingItems) {
    const existing = existingItems.find(
        (item) => item.code.toUpperCase() === String(code).toUpperCase()
    );
    if (!existing || existing.source == null)
        throw createDomainError('Không tìm thấy vật tư.', 404);
    const draft = validatePart({ ...input, code: existing.code });
    const stockChanged = !samePartValue(
        'stock_quantity',
        existing.stock_quantity,
        draft.stock_quantity
    );
    const stockConfirmed =
        draft.stock_quantity != null && (stockChanged || String(input.confirm_stock || '') === '1');
    const changed =
        trackedPartFields.some((field) => !samePartValue(field, existing[field], draft[field])) ||
        stockConfirmed;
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
    return updatePartItem(item.code, item);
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

export function previewGooglePartSync(rows, existingItems = []) {
    const known = new Map(existingItems.map((item) => [String(item.code).toUpperCase(), item]));
    const seen = new Set();
    const previewRows = rows.map((row) => {
        const code = String(row.code).toUpperCase();
        const duplicate = seen.has(code);
        seen.add(code);
        const existing = known.get(code);
        const sameSource =
            existing &&
            googleSheetSources.has(existing.source) &&
            (!existing.source_gid || Number(existing.source_gid) === Number(row.source_gid));
        const issue = duplicate
            ? 'Mã vật tư bị trùng trong Google Sheet'
            : existing && !sameSource
              ? 'Mã vật tư đã có trong hệ thống từ nguồn khác'
              : null;
        const action = issue
            ? 'review'
            : !existing
              ? 'create'
              : sameGooglePartSource(existing, row)
                ? 'unchanged'
                : 'update';
        return {
            ...row,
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

export async function syncGoogleParts(rows, existingItems = []) {
    const preview = previewGooglePartSync(rows, existingItems);
    if (!preview.create && !preview.update)
        return {
            create: preview.create,
            update: preview.update,
            review: preview.review,
            unchanged: preview.unchanged
        };
    await syncGooglePartItems(preview.rows, existingItems);
    return {
        create: preview.create,
        update: preview.update,
        review: preview.review,
        unchanged: preview.unchanged
    };
}
