import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';
import { readCreatedMachines } from '../services/erpmro/machine-store.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(root, '.env'), quiet: true });

const apply = process.argv.includes('--apply');
const readJson = async (relativePath) =>
    JSON.parse(await readFile(path.join(root, relativePath), 'utf8'));

function requireRows(value, field, label) {
    if (!Array.isArray(value)) throw new Error(`${label}.${field} must be an array`);
    return value;
}

function assertUnique(rows, key, label) {
    const values = rows.map((row) => String(row[key] ?? '').toUpperCase());
    if (values.some((value) => !value) || new Set(values).size !== values.length)
        throw new Error(`${label} contains missing or duplicate ${key} values`);
}

function getImportRows(machineStore, partStore, referenceData) {
    const storedMachines = requireRows(machineStore.machines, 'machines', 'machine store');
    const parts = requireRows(partStore.items, 'items', 'parts store');
    assertUnique(storedMachines, 'code', 'machines');
    assertUnique(parts, 'code', 'parts');

    const machineTeam = referenceData.assets_teams.find((team) => team.code === 'MACHINE');
    const teamsById = new Map(referenceData.assets_teams.map((team) => [Number(team.id), team]));
    const machines = storedMachines.map((machine) => {
        const defaultTeamId =
            ['sheet_import', 'repair_history'].includes(machine.source) && !machine.team_override
                ? machineTeam?.id
                : null;
        const teamId = Number(machine.team_id ?? defaultTeamId ?? 0) || null;
        const team = teamId == null ? null : teamsById.get(teamId);
        return { ...machine, team_id: teamId, team_code: team?.code || null };
    });

    const siteIds = new Set(machines.map((machine) => Number(machine.site_id)));
    const locationIds = new Set(machines.map((machine) => Number(machine.location_id)));
    const sites = referenceData.assets_sites.filter((site) => siteIds.has(Number(site.id)));
    const locations = referenceData.assets_locations.filter((location) =>
        locationIds.has(Number(location.id))
    );
    const referencedTeamIds = new Set(
        machines
            .map((machine) => machine.team_id)
            .filter((teamId) => teamId != null)
            .map(Number)
    );
    const teams = referenceData.assets_teams.filter((team) =>
        referencedTeamIds.has(Number(team.id))
    );
    const missingSiteIds = [...siteIds].filter(
        (id) => !sites.some((site) => Number(site.id) === id)
    );
    const missingLocationIds = [...locationIds].filter(
        (id) => !locations.some((location) => Number(location.id) === id)
    );
    const missingTeamIds = [...referencedTeamIds].filter((id) => !teamsById.has(id));
    if (missingSiteIds.length || missingLocationIds.length || missingTeamIds.length)
        throw new Error(
            `Missing catalog references: sites=${missingSiteIds.join(',')}; locations=${missingLocationIds.join(',')}; teams=${missingTeamIds.join(',')}`
        );

    return { sites, locations, teams, machines, parts };
}

const [machineStore, partStore, referenceData] = await Promise.all([
    readCreatedMachines(),
    readJson('var/erpmro/parts.json'),
    readJson('docs/mro/mockup-data.json')
]);
const rows = getImportRows(machineStore, partStore, referenceData);

console.log(
    JSON.stringify(
        {
            target: 'server Docker PostgreSQL via 127.0.0.1:5433/iot_platform',
            dryRun: !apply,
            sites: rows.sites.length,
            locations: rows.locations.length,
            teams: rows.teams.length,
            machines: rows.machines.length,
            machinesWithTeam: rows.machines.filter((machine) => machine.team_id != null).length,
            parts: rows.parts.length
        },
        null,
        2
    )
);

if (!apply) {
    console.log('No database changes made. Pass --apply to import into staging.');
    process.exit(0);
}

const { Pool } = pg;
const configuredConnectionString = process.env.POSTGRES_DATABASE_URL || process.env.DATABASE_URL;
if (!configuredConnectionString)
    throw new Error('POSTGRES_DATABASE_URL or DATABASE_URL is missing from .env');
const connectionString = configuredConnectionString.replace(
    'postgresql+asyncpg://',
    'postgresql://'
);
let targetUrl;
try {
    targetUrl = new URL(connectionString);
} catch {
    throw new Error('The PostgreSQL connection URL in .env is invalid');
}
const targetDatabase = targetUrl.pathname.replace(/^\/+|\/+$/g, '');
if (
    !['127.0.0.1', 'localhost'].includes(targetUrl.hostname) ||
    targetUrl.port !== '5433' ||
    targetDatabase !== 'iot_platform'
)
    throw new Error(
        'Refusing import: expected the server Docker database at localhost:5433/iot_platform'
    );
const expectedRole = decodeURIComponent(targetUrl.username);
const pool = new Pool({ connectionString, connectionTimeoutMillis: 5000 });

const machineColumns = [
    'id',
    'site_id',
    'team_id',
    'location_id',
    'code',
    'name',
    'group_code',
    'machine_type',
    'function_description',
    'dimensions',
    'model',
    'manufacturer',
    'is_mro_required',
    'retired_at',
    'source',
    'source_reference',
    'source_workshop',
    'image_filename',
    'updated_at'
];

const partColumns = [
    'code',
    'name',
    'manufacturer_part_no',
    'unit',
    'model',
    'supplier',
    'purchase_place',
    'purchase_price',
    'purchase_date',
    'is_active',
    'scope',
    'stock_quantity',
    'stock_source',
    'storage_location',
    'note',
    'machine_hint',
    'source_scope',
    'usage_source',
    'source',
    'source_sheet',
    'source_gid',
    'source_row',
    'source_url',
    'image_filename',
    'image_count',
    'stock_confirmed_at',
    'updated_at'
];

const toValues = (row, columns) => columns.map((column) => row[column] ?? null);
const placeholders = (count) =>
    Array.from({ length: count }, (_, index) => `$${index + 1}`).join(', ');
const updateSet = (columns, excluded = []) =>
    columns
        .filter((column) => !excluded.includes(column))
        .map((column) => `${column} = EXCLUDED.${column}`)
        .join(', ');

try {
    const client = await pool.connect();
    try {
        const target = await client.query(
            'SELECT current_database() AS database, current_user AS role'
        );
        if (target.rows[0]?.database !== targetDatabase || target.rows[0]?.role !== expectedRole)
            throw new Error('Refusing import: connected to an unexpected database or role');

        const schemaResult = await client.query(
            'SELECT schema_name FROM information_schema.schemata ' +
                "WHERE schema_name NOT LIKE 'pg_%' AND schema_name <> 'information_schema' " +
                'ORDER BY schema_name'
        );
        const schemas = schemaResult.rows.map((row) => row.schema_name);
        if (!['auth', 'erpmro'].every((schema) => schemas.includes(schema)))
            throw new Error(
                `Refusing import: required schemas are missing (${schemas.join(', ')})`
            );

        const requiredColumns = {
            assets_sites: ['id', 'code', 'name', 'is_active'],
            assets_locations: ['id', 'site_id', 'parent_id', 'code', 'name', 'location_type'],
            assets_teams: ['id', 'code', 'name', 'is_active'],
            assets_machines: machineColumns,
            parts_items: ['id', ...partColumns]
        };
        const columnResult = await client.query(
            'SELECT table_name, column_name FROM information_schema.columns ' +
                "WHERE table_schema = 'erpmro'"
        );
        const availableColumns = new Set(
            columnResult.rows.map((row) => `${row.table_name}.${row.column_name}`)
        );
        const missingColumns = Object.entries(requiredColumns).flatMap(([table, columns]) =>
            columns
                .filter((column) => !availableColumns.has(`${table}.${column}`))
                .map((column) => `${table}.${column}`)
        );
        if (missingColumns.length)
            throw new Error(
                `ERPMRO schema is incomplete; initialize a new database with sql/erpmro/schema.sql first. Missing: ${missingColumns.join(', ')}`
            );

        await client.query('BEGIN');
        for (const site of rows.sites) {
            await client.query(
                'INSERT INTO erpmro.assets_sites (id, code, name, is_active) ' +
                    'VALUES ($1, $2, $3, $4) ' +
                    'ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, is_active = EXCLUDED.is_active',
                [site.id, site.code, site.name, site.is_active]
            );
        }
        for (const location of rows.locations) {
            await client.query(
                'INSERT INTO erpmro.assets_locations ' +
                    '(id, site_id, parent_id, code, name, location_type) ' +
                    'VALUES ($1, $2, $3, $4, $5, $6) ' +
                    'ON CONFLICT (site_id, code) DO UPDATE SET ' +
                    'parent_id = EXCLUDED.parent_id, name = EXCLUDED.name, location_type = EXCLUDED.location_type',
                [
                    location.id,
                    location.site_id,
                    location.parent_id,
                    location.code,
                    location.name,
                    location.location_type
                ]
            );
        }
        for (const team of rows.teams) {
            await client.query(
                'INSERT INTO erpmro.assets_teams (id, code, name, is_active) ' +
                    'VALUES ($1, $2, $3, $4) ' +
                    'ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, is_active = EXCLUDED.is_active',
                [team.id, team.code, team.name, team.is_active]
            );
        }

        const teamIds = await client.query(
            'SELECT id, code FROM erpmro.assets_teams WHERE code = ANY($1::text[])',
            [rows.teams.map((team) => team.code)]
        );
        const teamIdByCode = new Map(teamIds.rows.map((row) => [row.code, Number(row.id)]));
        const teamCodeByOriginalId = new Map(
            rows.teams.map((team) => [Number(team.id), team.code])
        );

        for (const machine of rows.machines) {
            const teamCode =
                machine.team_id == null
                    ? null
                    : machine.team_code || teamCodeByOriginalId.get(Number(machine.team_id));
            const teamId = teamCode == null ? null : teamIdByCode.get(teamCode);
            if (teamCode != null && teamId == null)
                throw new Error(`Machine ${machine.code} references a missing team`);
            const values = toValues({ ...machine, team_id: teamId }, machineColumns);
            const mutableColumns = machineColumns.filter(
                (column) => !['id', 'code'].includes(column)
            );
            await client.query(
                `INSERT INTO erpmro.assets_machines (${machineColumns.join(', ')}) ` +
                    `VALUES (${placeholders(machineColumns.length)}) ` +
                    `ON CONFLICT (code) DO UPDATE SET ${updateSet(mutableColumns)}`,
                values
            );
        }

        for (const part of rows.parts) {
            const normalizedPart = {
                ...part,
                image_count:
                    Number.isInteger(Number(part.image_count)) && Number(part.image_count) >= 0
                        ? Number(part.image_count)
                        : 0
            };
            const values = toValues(normalizedPart, partColumns);
            await client.query(
                `INSERT INTO erpmro.parts_items (${partColumns.join(', ')}) ` +
                    `VALUES (${placeholders(partColumns.length)}) ` +
                    `ON CONFLICT (code) DO UPDATE SET ${updateSet(partColumns, ['code'])}`,
                values
            );
        }

        await client.query(
            "SELECT setval(pg_get_serial_sequence('erpmro.assets_sites', 'id'), COALESCE((SELECT MAX(id) FROM erpmro.assets_sites), 1), true), " +
                "setval(pg_get_serial_sequence('erpmro.assets_locations', 'id'), COALESCE((SELECT MAX(id) FROM erpmro.assets_locations), 1), true), " +
                "setval(pg_get_serial_sequence('erpmro.assets_teams', 'id'), COALESCE((SELECT MAX(id) FROM erpmro.assets_teams), 1), true), " +
                "setval(pg_get_serial_sequence('erpmro.assets_machines', 'id'), COALESCE((SELECT MAX(id) FROM erpmro.assets_machines), 1), true), " +
                "setval(pg_get_serial_sequence('erpmro.parts_items', 'id'), COALESCE((SELECT MAX(id) FROM erpmro.parts_items), 1), true)"
        );
        await client.query('COMMIT');
        const [machineCount, partCount] = await Promise.all([
            client.query('SELECT count(*)::integer AS count FROM erpmro.assets_machines'),
            client.query('SELECT count(*)::integer AS count FROM erpmro.parts_items')
        ]);
        console.log(
            JSON.stringify(
                {
                    committed: true,
                    machinesInDatabase: machineCount.rows[0].count,
                    partsInDatabase: partCount.rows[0].count
                },
                null,
                2
            )
        );
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
} finally {
    await pool.end();
}
