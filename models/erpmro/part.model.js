import { query, withTransaction } from '../../utils/postgres.js';

function normalizePart(row) {
    if (!row) return null;
    return {
        ...row,
        id: Number(row.id),
        stock_quantity: row.stock_quantity == null ? null : Number(row.stock_quantity),
        purchase_price: row.purchase_price == null ? null : Number(row.purchase_price),
        image_count: Number(row.image_count || 0),
        source_gid: row.source_gid == null ? null : Number(row.source_gid),
        source_row: row.source_row == null ? null : Number(row.source_row)
    };
}

export async function getPartItems({ includeInactive = false } = {}) {
    const { rows } = await query(
        'SELECT * FROM erpmro.parts_items ' +
            `${includeInactive ? '' : 'WHERE is_active=TRUE '}ORDER BY name, model, id`
    );
    return rows.map(normalizePart);
}

export async function getPartOperations() {
    const { rows } = await query('SELECT * FROM erpmro.parts_machine_bom ORDER BY id');
    return {
        parts_machine_bom: rows.map((row) => ({
            ...row,
            id: Number(row.id),
            machine_id: Number(row.machine_id),
            item_id: Number(row.item_id),
            quantity_required: Number(row.quantity_required)
        }))
    };
}

// Serialize catalog edits so two simultaneous syncs cannot create the same part.
export function withPartCatalog(work) {
    return withTransaction(async (client) => {
        await client.query('LOCK TABLE erpmro.parts_items IN SHARE ROW EXCLUSIVE MODE');
        const { rows } = await client.query('SELECT * FROM erpmro.parts_items');
        return work(client, rows.map(normalizePart));
    });
}

export async function insertPartItem(item, client) {
    const { rows } = await client.query(
        'INSERT INTO erpmro.parts_items ' +
            '(name,unit,model,supplier,purchase_place,purchase_price,purchase_date,' +
            'stock_quantity,storage_location,note,scope,source,is_active,stock_confirmed_at,updated_at) ' +
            "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'manual',TRUE," +
            'CASE WHEN $8::numeric IS NULL THEN NULL ELSE now() END,now()) RETURNING *',
        [
            item.name,
            item.unit,
            item.model || null,
            item.supplier || null,
            item.purchase_place || null,
            item.purchase_price,
            item.purchase_date,
            item.stock_quantity,
            item.storage_location || null,
            item.note || null,
            item.scope
        ]
    );
    return normalizePart(rows[0]);
}

export async function updatePartItem(id, item, client) {
    const { rows } = await client.query(
        'UPDATE erpmro.parts_items SET name=$2,scope=$3,model=$4,supplier=$5,' +
            'purchase_place=$6,purchase_price=$7,purchase_date=$8,unit=$9,' +
            'stock_quantity=$10,storage_location=$11,note=$12,source=$13,' +
            'stock_confirmed_at=$14,updated_at=$15,is_active=TRUE ' +
            'WHERE id=$1 RETURNING *',
        [
            id,
            item.name,
            item.scope,
            item.model || null,
            item.supplier || null,
            item.purchase_place || null,
            item.purchase_price,
            item.purchase_date,
            item.unit,
            item.stock_quantity,
            item.storage_location || null,
            item.note || null,
            item.source,
            item.stock_confirmed_at,
            item.updated_at
        ]
    );
    return normalizePart(rows[0]);
}

export async function syncGooglePartItems(client, rows) {
    for (const item of rows) {
        if (item.issue || !['create', 'update'].includes(item.action)) continue;
        const values = [
            item.name,
            item.unit,
            item.model || null,
            item.supplier || null,
            item.stock_quantity,
            item.stock_source || null,
            item.storage_location || null,
            item.note || null,
            item.machine_hint || null,
            item.scope,
            item.source_scope,
            item.usage_source || null,
            item.source_sheet,
            item.source_gid,
            item.source_row,
            item.source_url
        ];
        if (item.action === 'create') {
            await client.query(
                'INSERT INTO erpmro.parts_items (name,unit,model,supplier,stock_quantity,stock_source,storage_location,note,machine_hint,scope,source_scope,usage_source,source_sheet,source_gid,source_row,source_url,source,stock_confirmed_at) ' +
                    "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'google_sheet',CASE WHEN $5::numeric IS NOT NULL THEN now() END)",
                values
            );
        } else {
            await client.query(
                'UPDATE erpmro.parts_items SET name=$1,unit=$2,model=$3,supplier=$4,stock_quantity=$5,stock_source=$6,' +
                    'storage_location=$7,note=$8,machine_hint=$9,scope=$10,source_scope=$11,usage_source=$12,' +
                    "source_sheet=$13,source_gid=$14,source_row=$15,source_url=$16,source='google_sheet',updated_at=now()," +
                    'stock_confirmed_at=CASE WHEN $5::numeric IS NOT NULL AND stock_quantity IS DISTINCT FROM $5 THEN now() ELSE stock_confirmed_at END WHERE id=$17',
                [...values, item.id]
            );
        }
    }
}
