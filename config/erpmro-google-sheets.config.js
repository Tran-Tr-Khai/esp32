// Keep sheet IDs and per-tab column mappings here so importers and maintenance scripts stay aligned.
const partSheets = [
    // Column indexes are zero based in both CSV rows and XLSX drawing anchors.
    { scope: 'MRO', gid: 279080132, nameColumn: 3, imageColumn: 8 },
    { scope: 'WS4', gid: 350925568, nameColumn: 4, imageColumn: 9 },
    { scope: 'WS3', gid: 1552750596, nameColumn: 4, imageColumn: 9 },
    { scope: 'WS2', gid: 600134522, nameColumn: 4, imageColumn: 9 },
    { scope: 'WS1', gid: 1401789444, nameColumn: 3, imageColumn: 8 }
];
const machineSheets = [
    { workshop: 'WS1', gid: 936550284 },
    { workshop: 'WS2', gid: 280844704 },
    { workshop: 'WS3', gid: 152306886 },
    { workshop: 'WS4', gid: 1073056313 }
];

export const ERPMRO_GOOGLE_SHEETS = Object.freeze({
    fileId: '1Sg_IAHh_xnxqJlHa3O1qhGmAruH3GbQ6',
    machineImageCodeColumn: 'G',
    machines: Object.freeze(machineSheets.map((sheet) => Object.freeze(sheet))),
    parts: Object.freeze(partSheets.map((sheet) => Object.freeze(sheet))),
    repairHistory: Object.freeze({ gid: 1428915777, label: 'lịch sử' })
});
