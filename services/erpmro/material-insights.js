import {
    expandRepairPart,
    normalizeMaterialValue,
    splitCompositeIdentifiers
} from './repair-part-utils.js';
import {
    buildInventoryIndexes,
    findInventoryItemById,
    findInventoryItemByIdentifier,
    findInventoryItemByName
} from './parts-matching.js';

const number = (value, maxFractionDigits = 0) =>
    new Intl.NumberFormat('vi-VN', {
        maximumFractionDigits: maxFractionDigits
    }).format(value);

function formatStockValue(stockDetails) {
    if (!stockDetails.length || stockDetails.every(({ quantity }) => quantity == null)) return '—';
    const units = [...new Set(stockDetails.map(({ item }) => item.unit).filter(Boolean))];
    const quantities = stockDetails.map(({ quantity }) =>
        quantity == null ? '?' : number(quantity, 3)
    );
    if (units.length <= 1) return `${quantities.join(' / ')} ${units[0] || ''}`.trim();
    return stockDetails
        .map(({ item, quantity }) =>
            `${quantity == null ? '?' : number(quantity, 3)} ${item.unit || ''}`.trim()
        )
        .join(' / ');
}

function getRecentMonthAge(selectedMonth, asOfDate) {
    const selected = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(selectedMonth || '');
    const current = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(asOfDate || '').slice(0, 7));
    if (!selected || !current) return null;
    return (
        Number(current[1]) * 12 +
        Number(current[2]) -
        (Number(selected[1]) * 12 + Number(selected[2]))
    );
}

function repairPartTypeKey(part) {
    const code = normalizeMaterialValue(part.part_code);
    const name = normalizeMaterialValue(part.part_name);
    return part.item_id ? `item:${part.item_id}` : code ? `code:${code}` : `name:${name}`;
}

export function countDistinctRepairPartTypes(records) {
    const types = new Set();
    for (const record of records) {
        for (const sourcePart of record.parts || []) {
            for (const part of expandRepairPart(sourcePart)) {
                if (part.part_name || part.part_code) types.add(repairPartTypeKey(part));
            }
        }
    }
    return types.size;
}

function resolveInventoryItems(row, indexes, machineScopes) {
    const directItem = findInventoryItemById(row.itemId, indexes);
    if (directItem) return { items: [directItem], unmatchedIdentifiers: [] };

    const codeItem = findInventoryItemByIdentifier(row.code, indexes, machineScopes);
    if (codeItem) return { items: [codeItem], unmatchedIdentifiers: [] };

    const codeParts = splitCompositeIdentifiers(row.code);
    if (codeParts.length > 1) {
        const componentItems = codeParts.map((code) => ({
            code,
            item: findInventoryItemByIdentifier(code, indexes, machineScopes)
        }));
        const uniqueItems = [
            ...new Map(
                componentItems.filter(({ item }) => item).map(({ item }) => [String(item.id), item])
            ).values()
        ];
        if (uniqueItems.length)
            return {
                items: uniqueItems,
                unmatchedIdentifiers: componentItems
                    .filter(({ item }) => !item)
                    .map(({ code }) => code)
            };
    }

    const nameItem = findInventoryItemByName(row.name, indexes, machineScopes);
    return {
        items: nameItem ? [nameItem] : [],
        unmatchedIdentifiers: []
    };
}

function buildMachineScopes(data) {
    const locations = new Map(data.assets_locations.map((location) => [location.id, location]));
    return new Map(
        data.assets_machines.map((machine) => {
            let location = locations.get(machine.location_id);
            while (location?.parent_id != null) location = locations.get(location.parent_id);
            return [machine.id, location?.code || null];
        })
    );
}

export function buildRepairMaterialInsight(data, machineIds, month) {
    const stockComparisonMonthAge = getRecentMonthAge(month, data.meta.asOfLocalDate);
    const shouldCompareStock =
        stockComparisonMonthAge != null &&
        stockComparisonMonthAge >= 0 &&
        stockComparisonMonthAge <= 1;
    const records = data.maintenance_repair_records.filter(
        (record) =>
            machineIds.has(record.machine_id) &&
            String(record.incident_date || '').startsWith(month)
    );
    const byPart = new Map();
    const recordsWithParts = new Set();
    const machinesById = new Map(
        data.assets_machines.map((machine) => [String(machine.id), machine])
    );
    const inventoryIndexes = buildInventoryIndexes(data.parts_items);
    const machineScopes = buildMachineScopes(data);
    for (const record of records) {
        for (const sourcePart of record.parts || []) {
            for (const part of expandRepairPart(sourcePart)) {
                if (!part.part_name && !part.part_code) continue;
                recordsWithParts.add(record.id);
                const key = repairPartTypeKey(part);
                const row = byPart.get(key) || {
                    name: part.part_name || part.part_code,
                    code: part.part_code || '',
                    itemId: part.item_id || null,
                    repairIds: new Set(),
                    machineIds: new Set()
                };
                row.repairIds.add(record.id);
                row.machineIds.add(record.machine_id);
                byPart.set(key, row);
            }
        }
    }
    const rankedRows = [...byPart.values()]
        .map((row) => {
            const usedScopes = new Set(
                [...row.machineIds].map((machineId) => machineScopes.get(machineId)).filter(Boolean)
            );
            const { items, unmatchedIdentifiers } = resolveInventoryItems(
                row,
                inventoryIndexes,
                usedScopes
            );
            const stockDetails = items.map((item) => {
                const quantity = item.stock_quantity == null ? null : Number(item.stock_quantity);
                return {
                    item,
                    quantity: Number.isFinite(quantity) ? quantity : null
                };
            });
            const hasKnownStock = stockDetails.some((detail) => detail.quantity != null);
            const hasStockShortage =
                shouldCompareStock &&
                hasKnownStock &&
                stockDetails.some(
                    (detail) => detail.quantity != null && detail.quantity < row.repairIds.size
                );
            const hasComparableStock =
                shouldCompareStock &&
                stockDetails.length > 0 &&
                stockDetails.every((detail) => detail.quantity != null) &&
                unmatchedIdentifiers.length === 0;
            const hasStockAtUsage =
                hasComparableStock &&
                stockDetails.some((detail) => detail.quantity === row.repairIds.size);
            const stockLabel = stockDetails.length
                ? stockDetails
                      .map(({ item, quantity }) =>
                          `${stockDetails.length > 1 || quantity == null ? `${item.name}: ` : ''}${quantity == null ? 'Chưa cập nhật số tồn' : `${number(quantity, 3)} ${item.unit || ''}`}`.trim()
                      )
                      .join(' · ') +
                  (unmatchedIdentifiers.length
                      ? ` · ${unmatchedIdentifiers.length} mã chưa có trong danh mục`
                      : '')
                : 'Chưa có mã trong danh mục';
            const stockTone = hasStockShortage
                ? 'is-shortage'
                : !hasComparableStock
                  ? 'is-unknown'
                  : hasStockAtUsage
                    ? 'is-watch'
                    : 'is-available';
            const machines = [...row.machineIds]
                .map((machineId) => machinesById.get(String(machineId)))
                .filter((machine) => machine?.code)
                .sort((a, b) => a.code.localeCompare(b.code, 'vi'))
                .map(({ id, code, name }) => ({
                    id,
                    code,
                    name: name || code
                }));
            return {
                ...row,
                name: items.length === 1 && !unmatchedIdentifiers.length ? items[0].name : row.name,
                repairCount: row.repairIds.size,
                machineCount: row.machineIds.size,
                repairCountLabel: number(row.repairIds.size),
                machineCountLabel: number(row.machineIds.size),
                machines,
                imageFilename:
                    stockDetails.find(({ item }) => item.image_filename)?.item.image_filename ||
                    null,
                stockLabel,
                stockValueLabel: formatStockValue(stockDetails),
                stockTone
            };
        })
        .sort((a, b) => b.repairCount - a.repairCount || a.name.localeCompare(b.name, 'vi'));
    const stockSignals = shouldCompareStock
        ? [
              {
                  count: number(rankedRows.filter((row) => row.stockTone === 'is-shortage').length),
                  label: 'tồn thấp',
                  tone: 'is-shortage'
              },
              {
                  count: number(rankedRows.filter((row) => row.stockTone === 'is-watch').length),
                  label: 'sát mức ghi nhận',
                  tone: 'is-watch'
              },
              {
                  count: number(rankedRows.filter((row) => row.stockTone === 'is-unknown').length),
                  label: 'chưa rõ tồn',
                  tone: 'is-unknown'
              },
              {
                  count: number(
                      rankedRows.filter((row) => row.stockTone === 'is-available').length
                  ),
                  label: 'đang đủ',
                  tone: 'is-available'
              }
          ]
        : [];
    return {
        recordCount: number(recordsWithParts.size),
        partTypeCount: number(byPart.size),
        rows: rankedRows.map((row, index) => ({
            ...row,
            rankDisplay: number(index + 1)
        })),
        hasRows: rankedRows.length > 0,
        monthLabel: `${month.slice(5, 7)}/${month.slice(0, 4)}`,
        stockComparisonEnabled: shouldCompareStock,
        stockSignals,
        stockComparisonHint: shouldCompareStock
            ? 'Tồn hiện tại so với lượt ghi nhận'
            : 'Tháng lịch sử · không so tồn kho hiện tại'
    };
}
