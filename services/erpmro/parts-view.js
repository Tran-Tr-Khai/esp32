import { paginate } from './pagination.js';
import { buildSortHeaders, sortRecords } from './table-sort.js';
import { buildPartsUsage } from './parts-usage.js';
import { formatMroDate, formatMroDateKey } from './date-utils.js';

const partSortColumns = [
    { key: 'updatedAt', label: 'Ngày cập nhật' },
    { key: 'name', label: 'Tên vật tư' },
    { key: 'model', label: 'Model' },
    { key: 'supplier', label: 'Nhà cung cấp' },
    { key: 'purchasePrice', label: 'Giá mua', className: 'mro-cell-number' },
    { key: 'purchasePlace', label: 'Nơi mua' },
    { key: 'purchaseDate', label: 'Ngày mua' },
    { key: 'balance', label: 'Tồn ghi nhận', className: 'mro-cell-number' },
    { key: 'lastUsed', label: 'Lần dùng gần nhất' }
];

function partSortValue(item, key) {
    switch (key) {
        case 'updatedAt':
            return item.updatedAtValue;
        case 'name':
            return item.name;
        case 'model':
            return item.modelLabel === '—' ? null : item.modelLabel;
        case 'supplier':
            return item.supplierLabel === '—' ? null : item.supplierLabel;
        case 'purchasePrice':
            return item.purchase_price == null ? null : Number(item.purchase_price);
        case 'purchasePlace':
            return item.purchasePlaceLabel === '—' ? null : item.purchasePlaceLabel;
        case 'purchaseDate':
            return item.purchase_date || null;
        case 'balance':
            return item.balance;
        case 'lastUsed':
            return item.latestUseDate;
        default:
            return null;
    }
}

const number = (value) =>
    new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 3 }).format(value);
const currency = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });

function partSearchValues(item) {
    return [item.name, item.modelLabel, item.supplierLabel, item.purchasePlaceLabel].filter(
        Boolean
    );
}

function partSourceValues(item) {
    return [item.source_scope, ...(item.isRepairHistoryOnly ? ['repair_history'] : [])].filter(
        (value, index, values) => value && values.indexOf(value) === index
    );
}

function buildPartSearchSuggestions(items) {
    const suggestions = new Map();
    for (const item of items) {
        for (const rawValue of partSearchValues(item)) {
            const value = String(rawValue).trim();
            if (value && value !== '—') suggestions.set(value.toLocaleLowerCase('vi'), value);
        }
    }
    return [...suggestions.values()].sort((left, right) =>
        left.localeCompare(right, 'vi', { numeric: true, sensitivity: 'base' })
    );
}

export function buildPartsCatalog(data, query = {}) {
    const sites = data.assets_sites;
    const site = sites.find((item) => item.code === query.site);
    const search = String(query.search || '').trim();
    const needle = search.toLocaleLowerCase('vi');
    const requestedSource = String(query.source || '').trim();
    const partsUsage = buildPartsUsage(data);
    const catalogItems = [...data.parts_items, ...partsUsage.repairOnlyItems];
    const rows = catalogItems
        .map((item) => {
            const usageRows = partsUsage.usageById.get(String(item.id)) || [];
            const usageSiteIds = [
                ...new Set(usageRows.map((row) => row.siteId).filter((id) => id != null))
            ];
            const balance = item.stock_quantity;
            const latestUseDate = usageRows[0]?.date || null;
            const isRepairHistoryOnly =
                item.source === 'repair_history' || (item.source == null && usageRows.length > 0);
            const trackingBaseline = data.meta?.trackingStartedAt || null;
            const latestUsageRecordedAt = usageRows.reduce((latest, row) => {
                const value = row.recordedAt ? Date.parse(row.recordedAt) : NaN;
                return Number.isFinite(value) && value > latest ? value : latest;
            }, Number.NEGATIVE_INFINITY);
            const hasPostBaselineUsage =
                isRepairHistoryOnly &&
                Number.isFinite(latestUsageRecordedAt) &&
                trackingBaseline &&
                latestUsageRecordedAt > Date.parse(trackingBaseline);
            const updatedAtValue =
                item.updated_at ||
                item.created_at ||
                (hasPostBaselineUsage
                    ? new Date(latestUsageRecordedAt).toISOString()
                    : trackingBaseline);
            const stockConfirmedDate = formatMroDateKey(item.stock_confirmed_at);
            const stockTrackingStart = formatMroDateKey(item.created_at);
            const usedSinceStockConfirmation = usageRows.some((row) => {
                const usedDate = String(row.date || '').slice(0, 10);
                if (!/^\d{4}-\d{2}-\d{2}$/.test(usedDate)) return false;
                if (stockConfirmedDate) return usedDate > stockConfirmedDate;
                return !stockTrackingStart || usedDate >= stockTrackingStart;
            });
            return {
                ...item,
                source: item.source || (usageRows.length ? 'repair_history' : null),
                isCatalogItem: Number.isInteger(item.id),
                modelLabel: item.model || item.manufacturer_part_no || '—',
                supplierLabel: item.supplier || '—',
                purchasePlaceLabel: item.purchase_place || '—',
                purchasePriceLabel:
                    item.purchase_price == null ||
                    item.purchase_price === '' ||
                    !Number.isFinite(Number(item.purchase_price))
                        ? '—'
                        : `${currency.format(Number(item.purchase_price))} ₫`,
                purchaseDateLabel: item.purchase_date
                    ? String(item.purchase_date).slice(0, 10).split('-').reverse().join('/')
                    : '—',
                latestUseDate,
                latestUseDateLabel: usageRows[0]?.date
                    ? usageRows[0].date.split('-').reverse().join('/')
                    : 'Chưa ghi nhận',
                stockConfirmedAtLabel: item.stock_confirmed_at
                    ? formatMroDate(item.stock_confirmed_at)
                    : 'Chưa xác nhận',
                usageCount: usageRows.reduce((sum, row) => sum + row.useCount, 0),
                isRepairHistoryOnly,
                updatedAtValue,
                updatedAtLabel: formatMroDate(updatedAtValue),
                needsStockReview: !isRepairHistoryOnly && usedSinceStockConfirmation,
                scopeSiteIds: usageSiteIds.length ? usageSiteIds : [1],
                balance,
                balanceLabel:
                    item.stock_quantity == null ? 'Chưa rõ' : `${number(balance)} ${item.unit}`,
                isLowStock: item.stock_quantity === 0
            };
        })
        .filter((item) => item.is_active !== false && item.source != null);
    const scopedRows = rows.filter((item) => !site || item.scopeSiteIds.includes(site.id));
    const sourceOptions = [...new Set(rows.flatMap(partSourceValues))]
        .sort((left, right) => left.localeCompare(right, 'vi', { numeric: true }))
        .map((value) => ({
            value,
            label: value === 'repair_history' ? 'Lịch sử' : value,
            selected: requestedSource === value
        }));
    const sourceFilter = sourceOptions.some((option) => option.value === requestedSource)
        ? requestedSource
        : '';
    const filtered = scopedRows.filter(
        (item) =>
            (query.stock !== 'review' || item.needsStockReview) &&
            (!sourceFilter || partSourceValues(item).includes(sourceFilter)) &&
            (!needle || partSearchValues(item).join(' ').toLocaleLowerCase('vi').includes(needle))
    );
    const validSortKeys = new Set(partSortColumns.map(({ key }) => key));
    const sort = validSortKeys.has(query.sort) ? query.sort : 'name';
    const sortDirection = query.dir === 'desc' ? 'desc' : 'asc';
    const sorted = sortRecords(filtered, {
        key: sort,
        direction: sortDirection,
        valueFor: partSortValue,
        compareTieBreak: (left, right) =>
            String(left.id).localeCompare(String(right.id), 'vi', {
                numeric: true,
                sensitivity: 'base'
            })
    });
    const sortQuery = {
        site: site?.code || 'all',
        search,
        sort,
        dir: sortDirection,
        ...(sourceFilter ? { source: sourceFilter } : {}),
        ...(query.stock === 'review' ? { stock: 'review' } : {})
    };
    const stockReviewParams = new URLSearchParams({
        site: site?.code || 'all',
        search,
        sort,
        dir: sortDirection,
        ...(sourceFilter ? { source: sourceFilter } : {}),
        ...(query.stock === 'review' ? {} : { stock: 'review' })
    });
    const { rows: pageRows, pagination } = paginate(sorted, {
        page: query.page,
        path: '/maintenance/parts',
        query: sortQuery,
        label: 'vật tư',
        pageSize: 40
    });
    return {
        rows: pageRows,
        pagination,
        sort,
        sortDirection,
        updatedAtSortHeader: buildSortHeaders({
            columns: [partSortColumns[0]],
            sort,
            direction: sortDirection,
            path: '/maintenance/parts',
            query: sortQuery
        })[0],
        sortHeaders: buildSortHeaders({
            columns: partSortColumns.slice(1),
            sort,
            direction: sortDirection,
            path: '/maintenance/parts',
            query: sortQuery
        }),
        totalCount: rows.length,
        lowStockCount: rows.filter((item) => item.isLowStock).length,
        stockReviewCount: rows.filter((item) => item.needsStockReview).length,
        stockFilter: query.stock === 'review' ? 'review' : '',
        stockReviewUrl: `/maintenance/parts?${stockReviewParams}`,
        siteCode: site?.code || 'all',
        sourceFilter,
        sourceOptions,
        search,
        searchSuggestions: buildPartSearchSuggestions(scopedRows),
        sites: sites.map((item) => ({ ...item, selected: item.id === site?.id }))
    };
}
