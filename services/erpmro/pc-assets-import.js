import ExcelJS from 'exceljs';

const requiredColumns = ['no', 'department', 'name', 'type'];
const siteCodes = ['PNS1', 'PNS2'];
const headerAliases = new Map([
    ['no', 'no'],
    ['number', 'no'],
    ['department', 'department'],
    ['dept', 'department'],
    ['namepc', 'name'],
    ['pcname', 'name'],
    ['name', 'name'],
    ['windows', 'windows'],
    ['operatingsystem', 'windows'],
    ['model', 'model'],
    ['specifications', 'specifications'],
    ['specification', 'specifications'],
    ['specificaitions', 'specifications'],
    ['specs', 'specifications'],
    ['ram', 'ram'],
    ['monitor', 'monitor'],
    ['type', 'type'],
    ['types', 'type'],
    ['notes', 'notes'],
    ['note', 'notes']
]);

function cleanText(value) {
    return String(value ?? '')
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map((line) => line.trim())
        .join('\n')
        .trim();
}

function normalizedHeader(value) {
    return cleanText(value)
        .toLocaleLowerCase('en')
        .replace(/[^a-z0-9]/g, '');
}

function invalidWorkbook(message) {
    const error = new Error(message);
    error.status = 400;
    return error;
}

function readCellText(cell) {
    const sourceCell = cell.isMerged && cell.master ? cell.master : cell;
    const value = sourceCell.value;
    if (value === null || value === undefined) return '';
    if (typeof value === 'object' && !(value instanceof Date)) {
        if (Array.isArray(value.richText)) {
            return cleanText(value.richText.map((part) => part.text || '').join(''));
        }
        if ('result' in value) return cleanText(value.result);
        if ('text' in value) return cleanText(value.text);
        return '';
    }
    return cleanText(sourceCell.text || value);
}

function getSiteCode(sheetName) {
    const normalized = String(sheetName || '')
        .toLocaleUpperCase('en')
        .replace(/[^A-Z0-9]/g, '');
    return siteCodes.find((site) => normalized.includes(site)) || '';
}

function findColumns(sheet, site) {
    for (let rowNumber = 1; rowNumber <= Math.min(sheet.rowCount, 15); rowNumber += 1) {
        const candidateIndexes = new Map();
        sheet.getRow(rowNumber).eachCell({ includeEmpty: false }, (cell, columnNumber) => {
            const key = headerAliases.get(normalizedHeader(readCellText(cell)));
            if (key && !candidateIndexes.has(key)) candidateIndexes.set(key, columnNumber);
        });
        if (requiredColumns.every((key) => candidateIndexes.has(key))) {
            return { headerRowNumber: rowNumber, columnIndexes: candidateIndexes };
        }
    }

    throw invalidWorkbook(
        `Sheet ${site}: không tìm thấy hàng tiêu đề gồm No., Department, Name PC và Type trong 15 dòng đầu.`
    );
}

function parseSheet(sheet, site) {
    const { headerRowNumber, columnIndexes } = findColumns(sheet, site);
    const rows = [];
    const seenNumbers = new Set();
    const errors = [];

    for (let rowNumber = headerRowNumber + 1; rowNumber <= sheet.rowCount; rowNumber += 1) {
        const sourceRow = sheet.getRow(rowNumber);
        const record = {};
        for (const [field, columnNumber] of columnIndexes) {
            record[field] = readCellText(sourceRow.getCell(columnNumber));
        }

        // Summary and footer rows in the source workbook do not have asset identity fields.
        if (!record.no && !record.department && !record.name) continue;

        const errorPrefix = `Sheet ${site}, dòng ${rowNumber}:`;
        const noText = record.no || '';
        const no = /^\d+$/.test(noText) ? Number(noText) : NaN;
        const type = (record.type || '').toLocaleUpperCase('en');
        const name = record.name || '';
        if (!Number.isInteger(no) || no < 1) {
            errors.push(`${errorPrefix} No. phải là số nguyên dương.`);
        } else if (seenNumbers.has(no)) {
            errors.push(`${errorPrefix} No. ${no} bị trùng trong ${site}.`);
        }
        if (!record.department) errors.push(`${errorPrefix} thiếu Department.`);
        if (!name) errors.push(`${errorPrefix} thiếu Name PC.`);
        const validType = !type || type === 'PC' || type === 'LAPTOP';
        if (!validType) {
            errors.push(`${errorPrefix} Type phải là PC hoặc LAPTOP.`);
        }

        for (const [field, label] of [
            ['department', 'Department'],
            ['name', 'Name PC'],
            ['windows', 'Windows'],
            ['model', 'Model'],
            ['specifications', 'Specifications'],
            ['ram', 'RAM'],
            ['monitor', 'Monitor'],
            ['notes', 'Notes']
        ]) {
            if ((record[field] || '').length > 3000) {
                errors.push(`${errorPrefix} ${label} vượt quá 3.000 ký tự.`);
            }
        }

        if (Number.isInteger(no) && no > 0) seenNumbers.add(no);
        if (
            !Number.isInteger(no) ||
            no < 1 ||
            !record.department ||
            !name ||
            !validType
        ) {
            continue;
        }

        rows.push({
            site,
            no,
            department: record.department,
            name,
            windows: record.windows || '',
            model: record.model || '',
            specifications: record.specifications || '',
            ram: record.ram || '',
            monitor: record.monitor || '',
            type,
            notes: record.notes || ''
        });
    }

    if (errors.length) {
        const preview = errors.slice(0, 8).join(' ');
        const remaining = errors.length - Math.min(errors.length, 8);
        throw invalidWorkbook(`${preview}${remaining > 0 ? ` Còn ${remaining} lỗi khác.` : ''}`);
    }

    return rows;
}

export async function parsePcAssetWorkbook(buffer) {
    const workbook = new ExcelJS.Workbook();
    try {
        await workbook.xlsx.load(buffer);
    } catch {
        throw invalidWorkbook('Không đọc được file Excel. Hãy chọn một file .xlsx hợp lệ.');
    }

    const sheetsBySite = new Map();
    for (const sheet of workbook.worksheets) {
        const site = getSiteCode(sheet.name);
        if (!site) continue;
        if (sheetsBySite.has(site)) {
            throw invalidWorkbook(`File có nhiều hơn một sheet dữ liệu cho ${site}.`);
        }
        sheetsBySite.set(site, sheet);
    }

    const missingSites = siteCodes.filter((site) => !sheetsBySite.has(site));
    if (missingSites.length) {
        throw invalidWorkbook(
            `File cần có đủ hai sheet PNS1 và PNS2. Thiếu: ${missingSites.join(', ')}.`
        );
    }

    const rows = siteCodes.flatMap((site) => parseSheet(sheetsBySite.get(site), site));
    if (!rows.length) throw invalidWorkbook('Hai sheet không có dòng PC hoặc laptop để nhập.');
    if (rows.length > 5000) {
        throw invalidWorkbook('Snapshot vượt quá giới hạn 5.000 dòng thiết bị.');
    }

    return rows;
}
