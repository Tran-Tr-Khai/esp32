import { createHash } from 'node:crypto';
import { ERPMRO_GOOGLE_SHEETS } from '../../config/erpmro-google-sheets.config.js';
import { createDomainError } from './domain-error.js';

export function googleSheetExportUrl(gid, format = 'csv', fileId = ERPMRO_GOOGLE_SHEETS.fileId) {
    return `https://docs.google.com/spreadsheets/d/${fileId}/export?format=${format}&gid=${gid}`;
}

export function googleSheetCsvUrl(gid, fileId = ERPMRO_GOOGLE_SHEETS.fileId) {
    return googleSheetExportUrl(gid, 'csv', fileId);
}

export function googleSheetEditUrl(gid, range = '', fileId = ERPMRO_GOOGLE_SHEETS.fileId) {
    return `https://docs.google.com/spreadsheets/d/${fileId}/edit?gid=${gid}${range ? `#range=${range}` : ''}`;
}

export function cleanGoogleSheetCell(value) {
    return String(value ?? '')
        .trim()
        .replace(/\s+/g, ' ');
}

/** Parse quoted fields and embedded line breaks from a Google Sheets CSV export. */
export function parseCsv(csv) {
    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;
    for (let index = 0; index < csv.length; index += 1) {
        const char = csv[index];
        if (char === '"') {
            if (quoted && csv[index + 1] === '"') {
                field += '"';
                index += 1;
            } else quoted = !quoted;
        } else if (char === ',' && !quoted) {
            row.push(field);
            field = '';
        } else if ((char === '\n' || char === '\r') && !quoted) {
            if (char === '\r' && csv[index + 1] === '\n') index += 1;
            row.push(field);
            rows.push(row);
            row = [];
            field = '';
        } else field += char;
    }
    if (quoted) throw new Error('CSV nguồn có ô chưa đóng dấu ngoặc kép.');
    if (field || row.length) {
        row.push(field);
        rows.push(row);
    }
    return rows;
}

export async function fetchGoogleSheetCsvTab(
    tab,
    {
        fetcher = fetch,
        timeoutMs = 20000,
        maxBytes = 2_000_000,
        tooLargeStatus = 413,
        httpErrorMessage,
        tooLargeMessage
    } = {}
) {
    const label = tab.label || tab.workshop || tab.scope || `gid ${tab.gid}`;
    const response = await fetcher(googleSheetCsvUrl(tab.gid), {
        signal: AbortSignal.timeout(timeoutMs)
    });
    if (!response.ok) {
        const message =
            typeof httpErrorMessage === 'function'
                ? httpErrorMessage(tab, response.status)
                : httpErrorMessage;
        throw createDomainError(
            message || `Không tải được tab ${label} từ Google Sheet (${response.status}).`,
            502
        );
    }

    const csv = await response.text();
    if (csv.length > maxBytes) {
        const message =
            typeof tooLargeMessage === 'function' ? tooLargeMessage(tab) : tooLargeMessage;
        throw createDomainError(
            message || `Tab ${label} vượt giới hạn đọc dữ liệu.`,
            tooLargeStatus
        );
    }
    return { tab, csv };
}

export function fingerprintGoogleSheetCsv(csv) {
    return createHash('sha256').update(csv).digest('hex');
}

export function fingerprintGoogleSheetTabs(sheets) {
    return fingerprintGoogleSheetCsv(sheets.map(({ csv }) => csv).join('\u0000'));
}

export async function loadGoogleSheetCsvTabs(tabs, options = {}) {
    const sheets = await Promise.all(tabs.map((tab) => fetchGoogleSheetCsvTab(tab, options)));
    return { sheets, fingerprint: fingerprintGoogleSheetTabs(sheets) };
}
