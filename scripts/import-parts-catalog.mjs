import { readFile, writeFile } from 'node:fs/promises';
import { ERPMRO_GOOGLE_SHEETS } from '../config/erpmro-google-sheets.config.js';
import { parsePartsTab } from '../services/erpmro/parts-google-import.js';
import { loadGoogleSheetCsvTabs } from '../services/erpmro/google-sheet-source.js';

const tabs = ERPMRO_GOOGLE_SHEETS.parts;
const { sheets } = await loadGoogleSheetCsvTabs(tabs, {
    timeoutMs: 30000,
    maxBytes: Number.MAX_SAFE_INTEGER
});
const catalog = sheets.flatMap(({ tab, csv }) =>
    parsePartsTab(csv, tab).map((item) => {
        const catalogItem = { ...item };
        delete catalogItem.purchase_place;
        delete catalogItem.purchase_price;
        delete catalogItem.purchase_date;
        return catalogItem;
    })
);
catalog.forEach((item, index) => {
    item.id = 100000 + index;
});
const destination = new URL('../docs/mro/imported-parts-catalog.json', import.meta.url);
const previous = await readFile(destination, 'utf8')
    .then(JSON.parse)
    .catch((error) => {
        if (error.code === 'ENOENT') return { items: [] };
        throw error;
    });
const previousBySource = new Map();
for (const item of previous.items) {
    const sourceScope = item.source_scope || item.scope;
    previousBySource.set(`${item.source_gid}:${item.source_row}`, item);
    previousBySource.set(`${sourceScope}:${item.source_row}`, item);
}
for (const item of catalog) {
    const old =
        previousBySource.get(`${item.source_gid}:${item.source_row}`) ||
        previousBySource.get(`${item.source_scope}:${item.source_row}`);
    if (old?.name === item.name && old?.model === item.model) {
        item.image_filename = old.image_filename;
        item.image_count = old.image_count;
    }
}
await writeFile(
    destination,
    `${JSON.stringify({ source_file_id: ERPMRO_GOOGLE_SHEETS.fileId, imported_at: new Date().toISOString(), items: catalog }, null, 2)}\n`
);
console.log(
    JSON.stringify(
        {
            total: catalog.length,
            byScope: Object.fromEntries(
                tabs.map((tab) => [
                    tab.scope,
                    catalog.filter((item) => item.scope === tab.scope).length
                ])
            ),
            bySourceScope: Object.fromEntries(
                tabs.map((tab) => [
                    tab.scope,
                    catalog.filter((item) => item.source_scope === tab.scope).length
                ])
            ),
            stockNeedsReview: catalog.filter(
                (item) => item.stock_source && item.stock_quantity == null
            ).length
        },
        null,
        2
    )
);
