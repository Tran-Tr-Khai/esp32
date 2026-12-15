import {
    loadRepairGoogleSheet,
    syncRepairGoogleSheetPhotos
} from '../services/erpmro/repair-google-import.js';

const { rows } = await loadRepairGoogleSheet();
const result = await syncRepairGoogleSheetPhotos(rows);

console.log(
    JSON.stringify(
        {
            imagesDownloaded: result.added,
            eventsWithNewImages: result.rowsWithNewPhotos,
            sourceRowsScanned: result.sourceRowsVisible,
            sourceRowsTotal: result.sourceRowsTotal,
            partialImageScan: result.partial
        },
        null,
        2
    )
);
