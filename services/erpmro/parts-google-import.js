import { ERPMRO_GOOGLE_SHEETS } from '../../config/erpmro-google-sheets.config.js';
import {
    cleanGoogleSheetCell as clean,
    googleSheetEditUrl,
    loadGoogleSheetCsvTabs,
    parseCsv
} from './google-sheet-source.js';
import { validatePart } from './parts-store.js';

const partsSheets = ERPMRO_GOOGLE_SHEETS.parts;

export function parsePartsTab(csv, tab) {
    const rows = parseCsv(csv);
    const title = clean(rows[3]?.[2]).toUpperCase();
    const expected =
        tab.scope === 'MRO' ? 'SPARE PARTS MRO' : `SPARE PARTS WS-${tab.scope.slice(2)}`;
    if (title.replace('WS-01', 'WS-1') !== expected)
        throw new Error(`Tab ${tab.scope} không đúng mẫu (${title || 'không đọc được tiêu đề'}).`);
    if (!clean(rows[4]?.[tab.nameColumn]).includes('Material Name'))
        throw new Error(`Tab ${tab.scope} đã đổi cột tên vật tư; cần kiểm tra nguồn.`);

    const shift = tab.nameColumn - 3;
    const result = [];
    for (let index = 5; index < rows.length; index += 1) {
        const cells = rows[index];
        const name = clean(cells[tab.nameColumn]);
        if (!name) continue;
        const sourceRow = index + 1;
        const stockSource = clean(cells[7 + shift]);
        const stockMatch = stockSource.match(/^(\d+(?:[.,]\d+)?)(?:\s*(Mét|Cuộn))?$/iu);
        result.push({
            ...validatePart({
                code: `${tab.scope}-${String(sourceRow).padStart(3, '0')}`,
                name,
                scope: 'MRO',
                model: clean(cells[4 + shift]),
                supplier: clean(cells[5 + shift]),
                stock_quantity: stockMatch?.[1] || '',
                unit: stockMatch?.[2] || 'cái',
                storage_location: clean(cells[10 + shift]),
                note: clean(cells[9 + shift])
            }),
            machine_hint: tab.nameColumn === 4 ? clean(cells[3]) : '',
            source_scope: tab.scope,
            usage_source: clean(cells[6 + shift]),
            stock_source: stockSource,
            source_sheet: `SPARE PARTS ${tab.scope === 'MRO' ? 'MRO' : `WS-${tab.scope.slice(2)}`}`,
            source_gid: tab.gid,
            source_row: sourceRow,
            source_url: googleSheetEditUrl(tab.gid, `C${sourceRow}`)
        });
    }
    return result;
}

export async function loadPartsGoogleSheet(fetcher = fetch) {
    const { sheets, fingerprint } = await loadGoogleSheetCsvTabs(partsSheets, {
        fetcher,
        maxBytes: 2_000_000,
        tooLargeStatus: 502
    });
    return {
        fingerprint,
        rows: sheets.flatMap(({ tab, csv }) => parsePartsTab(csv, tab))
    };
}
