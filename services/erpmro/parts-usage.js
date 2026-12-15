import { createHash } from 'node:crypto';
import { expandRepairPart, normalizeMaterialValue as normalize } from './repair-part-utils.js';
import {
    addInventoryItemToIndexes,
    buildInventoryIndexes,
    findInventoryItemById,
    findInventoryItemByIdentifier,
    findInventoryItemByName
} from './parts-matching.js';

function partsFromReplacementText(value) {
    const chunks = String(value || '')
        .split(/[\r\n,;|]+/)
        .map((part) => part.trim())
        .filter(Boolean);
    return chunks.flatMap((chunk) => {
        const codes = [...chunk.matchAll(/\b[A-Z]{1,5}-[A-Z0-9]{1,12}(?:-[A-Z0-9]{1,12})*\b/gi)];
        if (!codes.length) return [{ part_name: chunk, part_code: '', quantity: null }];
        let previousEnd = 0;
        const parts = codes.map((match) => {
            const prefix = chunk.slice(previousEnd, match.index).trim();
            previousEnd = match.index + match[0].length;
            return {
                part_name: prefix || match[0],
                part_code: match[0],
                quantity: null
            };
        });
        const suffix = chunk.slice(previousEnd).trim();
        if (suffix) parts.push({ part_name: suffix, part_code: '', quantity: null });
        return parts;
    });
}

function findInventoryPart(part, indexes, machineScope) {
    const directItem = findInventoryItemById(part.item_id, indexes);
    if (directItem) return directItem;
    return (
        findInventoryItemByIdentifier(part.part_code, indexes, machineScope) ||
        findInventoryItemByIdentifier(repairOnlyPart(part).code, indexes, machineScope) ||
        findInventoryItemByName(part.part_name, indexes, machineScope)
    );
}

function repairOnlyPart(part) {
    const name = String(part.part_name || part.part_code || 'Linh kiện chưa rõ tên').trim();
    const sourceCode = String(part.part_code || '').trim();
    const fingerprint = normalize(sourceCode || name) || (sourceCode || name).toUpperCase();
    const hash = createHash('sha256').update(fingerprint).digest('hex').slice(0, 12).toUpperCase();
    const code = /^[A-Z0-9][A-Z0-9-]{1,79}$/i.test(sourceCode)
        ? sourceCode.toUpperCase()
        : `RH-${hash}`;
    return {
        id: `repair-history-${hash}`,
        code,
        name,
        model: '',
        manufacturer_part_no: '',
        legacy_code: sourceCode && sourceCode.toUpperCase() !== code ? sourceCode : '',
        supplier: '',
        purchase_place: '',
        purchase_price: null,
        purchase_date: null,
        scope: 'MRO',
        unit: 'cái',
        stock_quantity: null,
        storage_location: '',
        is_active: true,
        source: 'repair_history'
    };
}

function repairPartKey(part) {
    const value = String(part.part_code || part.part_name || '').trim();
    return normalize(value) || value.toUpperCase();
}

export function buildPartsUsage(data) {
    const indexes = buildInventoryIndexes(data.parts_items || []);
    const locationsById = new Map(
        (data.assets_locations || []).map((location) => [String(location.id), location])
    );
    const getSiteId = (machine) => {
        if (machine?.site_id != null) return machine.site_id;
        let location = locationsById.get(String(machine?.location_id));
        const seen = new Set();
        while (location?.parent_id != null && !seen.has(String(location.id))) {
            seen.add(String(location.id));
            location = locationsById.get(String(location.parent_id));
        }
        return location?.site_id ?? null;
    };
    const getMachineScope = (machine) => {
        let location = locationsById.get(String(machine?.location_id));
        const seen = new Set();
        while (location && !seen.has(String(location.id))) {
            if (/^WS[1-4]$/i.test(String(location.code || '')))
                return String(location.code).toUpperCase();
            seen.add(String(location.id));
            location =
                location.parent_id == null ? null : locationsById.get(String(location.parent_id));
        }
        const prefix = String(machine?.code || '')
            .split('-')[0]
            .toUpperCase();
        return /^WS[1-4]$/.test(prefix) ? prefix : 'MRO';
    };
    const machinesById = new Map(
        (data.assets_machines || []).map((machine) => [String(machine.id), machine])
    );
    const machinesByCode = new Map(
        (data.assets_machines || []).map((machine) => [
            String(machine.code || '').toUpperCase(),
            machine
        ])
    );
    const repairOnlyByKey = new Map();
    const usageByCode = new Map();

    for (const record of data.maintenance_repair_records || []) {
        const recordedParts = Array.isArray(record.parts) ? record.parts : [];
        const sourceParts = recordedParts.length
            ? recordedParts
            : partsFromReplacementText(record.replaced_parts_text);
        const machine =
            machinesById.get(String(record.machine_id)) ||
            machinesByCode.get(String(record.source_machine_code || '').toUpperCase());
        const machineScope = getMachineScope(machine);
        for (const sourcePart of sourceParts) {
            for (const part of expandRepairPart(sourcePart)) {
                if (!part.part_name && !part.part_code) continue;
                let item = findInventoryPart(part, indexes, machineScope);
                if (!item) {
                    const sourceKey = repairPartKey(part);
                    item = repairOnlyByKey.get(sourceKey);
                    if (!item) {
                        item = repairOnlyPart(part);
                        repairOnlyByKey.set(sourceKey, item);
                        addInventoryItemToIndexes(indexes, item);
                    }
                }

                const codeKey = normalize(item.code);
                if (!codeKey) continue;
                const rows = usageByCode.get(codeKey) || new Map();
                const recordKey = `${record.source || ''}:${record.id}`;
                const date = String(record.incident_date || '').slice(0, 10);
                const quantity = Number(part.quantity);
                const usedQuantity = Number.isFinite(quantity) && quantity > 0 ? quantity : 1;
                const existing = rows.get(recordKey);
                rows.set(recordKey, {
                    repairId: record.id,
                    date,
                    recordedAt: record.updated_at || record.created_at || null,
                    machineId: machine?.id ?? null,
                    machineCode: machine?.code || record.source_machine_code || '',
                    siteId: getSiteId(machine),
                    useCount: (existing?.useCount || 0) + usedQuantity
                });
                usageByCode.set(codeKey, rows);
            }
        }
    }

    return {
        repairOnlyItems: [...repairOnlyByKey.values()],
        usageByCode: new Map(
            [...usageByCode].map(([code, rows]) => [
                code,
                [...rows.values()].sort(
                    (left, right) =>
                        right.date.localeCompare(left.date) ||
                        Number(right.repairId) - Number(left.repairId)
                )
            ])
        )
    };
}

export function buildPartUsageHistory(data, code, requestedMonth) {
    const usage = buildPartsUsage(data);
    const codeKey = normalize(code);
    const item = [...(data.parts_items || []), ...usage.repairOnlyItems].find(
        (part) => normalize(part.code) === codeKey
    );
    const rows = usage.usageByCode.get(codeKey) || [];
    const months = [...new Set(rows.map((row) => row.date.slice(0, 7)).filter(Boolean))].sort(
        (left, right) => right.localeCompare(left)
    );
    const requested = String(requestedMonth || '');
    const month =
        /^\d{4}-(0[1-9]|1[0-2])$/.test(requested) && months.includes(requested) ? requested : 'all';
    return {
        item: item || null,
        month,
        months,
        totalUses: rows.reduce((sum, row) => sum + row.useCount, 0),
        rows: month === 'all' ? rows : rows.filter((row) => row.date.startsWith(month))
    };
}
