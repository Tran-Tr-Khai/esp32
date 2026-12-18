import { ERPMRO_GOOGLE_SHEETS } from '../../config/erpmro-google-sheets.config.js';
import {
    cleanGoogleSheetCell as clean,
    loadGoogleSheetCsvTabs,
    parseCsv
} from './google-sheet-source.js';

const workshopSheets = ERPMRO_GOOGLE_SHEETS.machines;

export function parseWorkshopSheet(csv, workshop, gid) {
    const rows = parseCsv(csv);
    if (!(rows[4] || []).some((cell) => clean(cell).toLowerCase().includes('asset code'))) {
        throw new Error(`Tab ${workshop} đã đổi cấu trúc cột Asset Code; cần kiểm tra lại nguồn.`);
    }
    const headers = (rows[4] || []).map((value) =>
        clean(value)
            .toLocaleLowerCase('vi')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9]+/g, ' ')
            .trim()
    );
    const findColumn = (predicate) => headers.findIndex(predicate);
    const columns = {
        machineType: findColumn((header) => header.includes('machine') || header === 'may'),
        name: findColumn((header) => header.includes('part name') || header === 'ten may'),
        code: findColumn((header) => header.includes('asset code')),
        manufacturer: findColumn((header) => header.includes('where buy')),
        functionDescription: findColumn(
            (header) => header === 'function' || header.includes('function ')
        ),
        model: findColumn((header) => header === 'model'),
        dimensions: findColumn((header) => header.includes('dimensions'))
    };
    if (columns.code < 0 || columns.name < 0 || columns.machineType < 0) {
        throw new Error('Tab ' + workshop + ' đã đổi cấu trúc cột máy; cần kiểm tra lại nguồn.');
    }
    const valueAt = (cells, column) => (column < 0 ? '' : clean(cells[column]));
    return rows
        .slice(5)
        .map((cells, index) => {
            const code = valueAt(cells, columns.code).toUpperCase();
            const name = valueAt(cells, columns.name);
            return {
                workshop,
                gid,
                sourceRow: index + 6,
                sourceNo: clean(cells[2]),
                code,
                name,
                machineType: valueAt(cells, columns.machineType),
                manufacturer: valueAt(cells, columns.manufacturer),
                functionDescription: valueAt(cells, columns.functionDescription),
                model: valueAt(cells, columns.model),
                dimensions: valueAt(cells, columns.dimensions)
            };
        })
        .filter((row) => row.code || row.name);
}

function sameImportedMachine(machine, row) {
    if (Number(machine.site_id) !== 1) return false;
    const fields = {
        name: row.name,
        manufacturer: row.manufacturer || machine.manufacturer || null,
        model: row.model || machine.model || null,
        machine_type: row.machineType || machine.machine_type || null,
        function_description: row.functionDescription || machine.function_description || null,
        dimensions: row.dimensions || machine.dimensions || null,
        group_code: row.code.split('-')[1] || null
    };
    return Object.entries(fields).every(([field, value]) => clean(machine[field]) === clean(value));
}

export function previewAssetImport(sourceRows, existingMachines = [], locations = []) {
    const counts = new Map();
    sourceRows.forEach((row) => counts.set(row.code, (counts.get(row.code) || 0) + 1));
    const existing = new Map(
        existingMachines.map((machine) => [machine.code.toUpperCase(), machine])
    );
    const locationByWorkshop = new Map(
        locations
            .filter((location) => location.site_id === 1)
            .map((location) => [location.code, location.id])
    );
    const rows = sourceRows.map((row) => {
        let issue = null;
        if (!row.code) issue = 'Thiếu mã máy';
        else if (!/^[A-Z0-9]+(?:-[A-Z0-9]+)+$/.test(row.code))
            issue = 'Mã dải/nhóm máy; cần tách từng máy';
        else if (!row.code.startsWith(`${row.workshop}-`)) issue = 'Mã máy khác workshop của tab';
        else if (counts.get(row.code) > 1) issue = 'Mã trùng trong nguồn';
        else if (!row.name) issue = 'Thiếu tên máy';
        const prior = existing.get(row.code);
        const unchanged =
            !issue &&
            prior &&
            sameImportedMachine(prior, row) &&
            (locationByWorkshop.has(row.workshop)
                ? Number(prior.location_id) === Number(locationByWorkshop.get(row.workshop))
                : true);
        if (
            !issue &&
            prior &&
            !unchanged &&
            !['sheet_import', 'repair_history'].includes(prior.source)
        )
            issue = 'Máy đã chỉnh thủ công, cần đối soát';
        return {
            ...row,
            issue,
            action: issue ? 'review' : !prior ? 'create' : unchanged ? 'unchanged' : 'update'
        };
    });
    const byWorkshop = workshopSheets.map(({ workshop }) => ({
        workshop,
        total: rows.filter((row) => row.workshop === workshop).length,
        ready: rows.filter((row) => row.workshop === workshop && !row.issue).length,
        create: rows.filter((row) => row.workshop === workshop && row.action === 'create').length,
        update: rows.filter((row) => row.workshop === workshop && row.action === 'update').length,
        unchanged: rows.filter((row) => row.workshop === workshop && row.action === 'unchanged')
            .length,
        review: rows.filter((row) => row.workshop === workshop && row.action === 'review').length
    }));
    return {
        rows,
        byWorkshop,
        total: rows.length,
        ready: rows.filter((row) => !row.issue).length,
        create: rows.filter((row) => row.action === 'create').length,
        update: rows.filter((row) => row.action === 'update').length,
        unchanged: rows.filter((row) => row.action === 'unchanged').length,
        review: rows.filter((row) => row.issue).length
    };
}

export async function loadAssetSource(fetcher = fetch) {
    const { sheets, fingerprint } = await loadGoogleSheetCsvTabs(workshopSheets, {
        fetcher,
        maxBytes: 2_000_000,
        tooLargeStatus: 502,
        httpErrorMessage: (tab, status) => `Không đọc được tab ${tab.workshop} (${status}).`,
        tooLargeMessage: (tab) => `Tab ${tab.workshop} quá lớn để xem trước.`
    });
    return {
        fingerprint,
        rows: sheets.flatMap(({ tab, csv }) => parseWorkshopSheet(csv, tab.workshop, tab.gid))
    };
}
