import XLSX from 'xlsx';

const REQUIRED_HEADERS = ['PK #', 'OUT NO', 'DATE', 'FABRIC', 'INVOICE NO'];
const QUANTITY_UNITS = new Set(['ROLL', 'KGS', 'YDS', 'MTS']);

function text(value) {
    if (value == null) return '';
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    return String(value).trim();
}

function headerKey(value) {
    return text(value)
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toUpperCase();
}

function number(value, label, rowNumber) {
    const normalized = text(value).replace(/,/g, '');
    const parsed = Number(normalized);
    if (!normalized || !Number.isFinite(parsed) || parsed < 0) {
        throw new Error(`${label} không hợp lệ tại dòng ${rowNumber}`);
    }
    return parsed;
}

function dateValue(value) {
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
        return value.toISOString().slice(0, 10);
    }
    const raw = text(value).slice(0, 10).replaceAll('/', '-');
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
    return null;
}

function findHeaderRow(rows) {
    for (let index = 0; index < Math.min(rows.length, 30); index += 1) {
        const keys = new Set(rows[index].map(headerKey));
        if (REQUIRED_HEADERS.every((header) => keys.has(header))) return index;
    }
    throw new Error(`Không tìm thấy header 7449 (${REQUIRED_HEADERS.join(', ')})`);
}

function columnPositions(rows, headerIndex) {
    const top = rows[headerIndex].map(headerKey);
    const sub = (rows[headerIndex + 1] || []).map(headerKey);
    const positions = new Map();

    top.forEach((header, index) => {
        if (header && !positions.has(header)) positions.set(header, index);
        if (QUANTITY_UNITS.has(sub[index])) positions.set(sub[index], index);
    });

    for (const required of [...REQUIRED_HEADERS, 'ROLL', 'MTS']) {
        if (!positions.has(required)) throw new Error(`File 7449 thiếu cột ${required}`);
    }
    return positions;
}

function valueAt(row, positions, header) {
    return row[positions.get(header)];
}

function distinct(values) {
    return [...new Set(values.filter(Boolean))];
}

function aggregateRows(sourceRows) {
    const groups = new Map();
    for (const row of sourceRows) {
        const current = groups.get(row.sop) || [];
        current.push(row);
        groups.set(row.sop, current);
    }

    const warnings = [];
    const orders = [...groups.entries()]
        .map(([sop, rows]) => {
            const fields = {
                productionDate: distinct(rows.map((row) => row.productionDate)),
                customer: distinct(rows.map((row) => row.customer)),
                poNo: distinct(rows.map((row) => row.poNo)),
                orderNo: distinct(rows.map((row) => row.orderNo)),
                itemNo: distinct(rows.map((row) => row.itemNo)),
                fabric: distinct(rows.map((row) => row.fabric)),
                spec: distinct(rows.map((row) => row.spec)),
                color: distinct(rows.map((row) => row.color))
            };
            for (const [field, values] of Object.entries(fields)) {
                if (values.length > 1) {
                    warnings.push(`${sop}: có ${values.length} giá trị ${field} khác nhau`);
                }
            }
            return {
                sop,
                productionDate: fields.productionDate[0] || null,
                customer: fields.customer.join(' / ') || null,
                poNo: fields.poNo.join(' / ') || null,
                orderNo: fields.orderNo.join(' / ') || null,
                itemNo: fields.itemNo.join(' / ') || null,
                fabric: fields.fabric.join(' / ') || null,
                spec: fields.spec.join(' / ') || null,
                color: fields.color.join(' / ') || null,
                plannedMeters: rows.reduce((total, row) => total + row.meters, 0),
                plannedRolls: rows.reduce((total, row) => total + row.rolls, 0),
                sourceLineCount: rows.length
            };
        })
        .sort((left, right) => left.sop.localeCompare(right.sop));

    return { orders, warnings };
}

export function parseTenterPlanRows(rows) {
    const headerIndex = findHeaderRow(rows);
    const positions = columnPositions(rows, headerIndex);
    const dataStart = headerIndex + 2;
    const sourceRows = [];
    const seenOutNumbers = new Set();
    const warnings = [];

    for (let index = dataStart; index < rows.length; index += 1) {
        const row = rows[index];
        const rowNumber = index + 1;
        if (!row?.some((value) => text(value))) continue;

        const sop = headerKey(valueAt(row, positions, 'INVOICE NO'));
        const outNo = headerKey(valueAt(row, positions, 'OUT NO'));
        const pkNo = headerKey(valueAt(row, positions, 'PK #'));
        if (!sop && !outNo && !pkNo) continue;
        if (!sop.startsWith('PD')) {
            warnings.push(`Bỏ qua dòng ${rowNumber}: INVOICE NO không phải mã PD`);
            continue;
        }
        if (!outNo) throw new Error(`Thiếu OUT NO tại dòng ${rowNumber}`);
        if (seenOutNumbers.has(outNo)) {
            warnings.push(`Bỏ qua OUT NO trùng ${outNo} tại dòng ${rowNumber}`);
            continue;
        }
        seenOutNumbers.add(outNo);

        sourceRows.push({
            sop,
            productionDate: dateValue(valueAt(row, positions, 'DATE')),
            customer: text(valueAt(row, positions, 'CUSTOMER')),
            poNo: text(valueAt(row, positions, 'PO #')),
            orderNo: text(valueAt(row, positions, 'ORDER #')),
            itemNo: text(valueAt(row, positions, 'ITEM NO')),
            fabric: text(valueAt(row, positions, 'FABRIC')),
            spec: text(valueAt(row, positions, 'SPEC')),
            color: text(valueAt(row, positions, 'COLOR')),
            rolls: number(valueAt(row, positions, 'ROLL'), 'ROLL', rowNumber),
            meters: number(valueAt(row, positions, 'MTS'), 'MTS', rowNumber)
        });
    }

    if (!sourceRows.length) throw new Error('File 7449 không có dòng SOP hợp lệ');
    const aggregated = aggregateRows(sourceRows);
    return {
        orders: aggregated.orders,
        warnings: [...warnings, ...aggregated.warnings],
        rowCount: sourceRows.length,
        orderCount: aggregated.orders.length,
        totalMeters: aggregated.orders.reduce((total, order) => total + order.plannedMeters, 0)
    };
}

export function parseTenterPlanWorkbook(buffer, filename = '7449.xlsx') {
    const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
    const sheetName = workbook.SheetNames[0];
    if (!sheetName) throw new Error(`${filename}: file Excel không có worksheet`);
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
        header: 1,
        raw: true,
        defval: ''
    });
    return parseTenterPlanRows(rows);
}
