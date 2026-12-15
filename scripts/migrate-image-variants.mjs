import { stat } from 'node:fs/promises';
import {
    machineImageDirectoryUrl,
    repairImageDirectoryUrl
} from '../config/erpmro-storage.config.js';
import { getMaintenanceData } from '../services/erpmro/data-source.js';
import { prepareMachineImage } from '../services/erpmro/machine-image.js';
import { prepareRepairImage } from '../services/erpmro/repair-image.js';
import { readFile } from 'node:fs/promises';

const data = await getMaintenanceData();
const source = JSON.parse(
    await readFile(new URL('../var/erpmro/repair-import-review.json', import.meta.url), 'utf8')
);
const machines = [
    ...new Set(data.assets_machines.map((machine) => machine.image_filename).filter(Boolean))
];
const repairs = [
    ...new Set(
        source.records.flatMap((record) => record.photo_files.map((photo) => photo.filename))
    )
];
const jobs = [
    ...machines.map((filename) => ({ type: 'machine', filename })),
    ...repairs.map((filename) => ({ type: 'repair', filename }))
];
let index = 0;
let done = 0;
const results = [];
async function worker() {
    while (index < jobs.length) {
        const job = jobs[index++];
        if (job.type === 'machine') await prepareMachineImage(job.filename);
        else await prepareRepairImage(job.filename);
        const directory =
            job.type === 'machine' ? machineImageDirectoryUrl : repairImageDirectoryUrl;
        const stem = job.filename.replace(/\.[^.]+$/, '');
        const original = (await stat(new URL(job.filename, directory))).size;
        const thumb = (await stat(new URL(`${stem}.thumb.webp`, directory))).size;
        const preview = (await stat(new URL(`${stem}.preview.webp`, directory))).size;
        results.push({ type: job.type, original, thumb, preview });
        done += 1;
        if (done % 25 === 0 || done === jobs.length)
            console.log(`Processed ${done}/${jobs.length}`);
    }
}
await Promise.all(Array.from({ length: 4 }, () => worker()));
const sum = (type, field) =>
    results.filter((item) => item.type === type).reduce((total, item) => total + item[field], 0);
console.log(
    JSON.stringify(
        {
            machine: machines.length,
            repair: repairs.length,
            machineMB: Object.fromEntries(
                ['original', 'thumb', 'preview'].map((field) => [
                    field,
                    +(sum('machine', field) / 1048576).toFixed(2)
                ])
            ),
            repairMB: Object.fromEntries(
                ['original', 'thumb', 'preview'].map((field) => [
                    field,
                    +(sum('repair', field) / 1048576).toFixed(2)
                ])
            )
        },
        null,
        2
    )
);
