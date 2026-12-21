import ExcelJS from 'exceljs';

const requiredColumns = ['no', 'department', 'name', 'type'];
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
    return cleanText(cell.text || cell.value);
}

export async function parsePcAssetWorkbook(buffer) {
    const workbook = new ExcelJS.Workbook();
    try {
        await workbook.xlsx.load(buffer);
    } catch {
        throw invalidWorkbook('Không đọc được file Excel. Hãy chọn một file .xlsx hợp lệ.');
    }

    const sheet = workbook.worksheets[0];
    if (!sheet) throw invalidWorkbook('File Excel không có worksheet để nhập dữ liệu.');

    let headerRowNumber = 0;
    let columnIndexes = new Map();
    for (let rowNumber = 1; rowNumber <= Math.min(sheet.rowCount, 15); rowNumber += 1) {
        const candidateIndexes = new Map();
        sheet.getRow(rowNumber).eachCell({ includeEmpty: false }, (cell, columnNumber) => {
            const key = headerAliases.get(normalizedHeader(readCellText(cell)));
            if (key && !candidateIndexes.has(key)) candidateIndexes.set(key, columnNumber);
        });
        if (requiredColumns.every((key) => candidateIndexes.has(key))) {
            headerRowNumber = rowNumber;
            columnIndexes = candidateIndexes;
            break;
        }
    }

    if (!headerRowNumber) {
        throw invalidWorkbook(
            'Không tìm thấy hàng tiêu đề gồm No., Department, Name PC và Type trong 15 dòng đầu.'
        );
    }

    const rows = [];
    const seenNumbers = new Set();
    const errors = [];
    for (let rowNumber = headerRowNumber + 1; rowNumber <= sheet.rowCount; rowNumber += 1) {
        const sourceRow = sheet.getRow(rowNumber);
        const record = {};
        for (const [field, columnNumber] of columnIndexes) {
            record[field] = readCellText(sourceRow.getCell(columnNumber));
        }
        if (Object.values(record).every((value) => !value)) continue;
        if (!record.no && !record.department && !record.name && !record.type) continue;

        const noText = record.no || '';
        const no = /^\d+$/.test(noText) ? Number(noText) : NaN;
        const type = (record.type || '').toLocaleUpperCase('en');
        const name = record.name || '';
        if (!Number.isInteger(no) || no < 1)
            errors.push(`Dòng ${rowNumber}: No. phải là số nguyên dương.`);
        else if (seenNumbers.has(no)) errors.push(`Dòng ${rowNumber}: No. ${no} bị trùng.`);
        if (!record.department) errors.push(`Dòng ${rowNumber}: thiếu Department.`);
        if (!name) errors.push(`Dòng ${rowNumber}: thiếu Name PC.`);
        if (!['PC', 'LAPTOP'].includes(type)) {
            errors.push(`Dòng ${rowNumber}: Type phải là PC hoặc LAPTOP.`);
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
                errors.push(`Dòng ${rowNumber}: ${label} vượt quá 3.000 ký tự.`);
            }
        }
        if (Number.isInteger(no) && no > 0) seenNumbers.add(no);
        if (
            !Number.isInteger(no) ||
            no < 1 ||
            !record.department ||
            !name ||
            !['PC', 'LAPTOP'].includes(type)
        ) {
            continue;
        }
        rows.push({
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
        if (rows.length > 5000) {
            throw invalidWorkbook('Snapshot vượt quá giới hạn 5.000 dòng thiết bị.');
        }
    }

    if (errors.length) {
        const preview = errors.slice(0, 8).join(' ');
        const remaining = errors.length - Math.min(errors.length, 8);
        throw invalidWorkbook(`${preview}${remaining > 0 ? ` Còn ${remaining} lỗi khác.` : ''}`);
    }
    if (!rows.length) throw invalidWorkbook('Worksheet không có dòng PC hoặc laptop để nhập.');

    return rows;
}
