import fs from 'node:fs/promises';

import { closePostgres, query } from '../utils/postgres.js';

try {
    const sql = await fs.readFile(
        new URL('../sql/tenter/01_create_plan_and_runs.sql', import.meta.url),
        'utf8'
    );
    await query(sql);
    const { rows } = await query(`
        SELECT table_schema, table_name
        FROM information_schema.tables
        WHERE table_schema = 'tenter'
          AND table_name IN ('plan_orders', 'runs')
        ORDER BY table_name
    `);
    console.log(
        `Tenter schema ready: ${rows.map((row) => `${row.table_schema}.${row.table_name}`).join(', ')}`
    );
} finally {
    await closePostgres();
}
