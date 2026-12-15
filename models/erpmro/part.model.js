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
            `${includeInactive ? '' : 'WHERE is_active=TRUE '}ORDER BY code`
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

export async function insertPartItem(item) {
    const { rows } = await query(
        'INSERT INTO erpmro.parts_items ' +
            '(code,name,unit,model,supplier,purchase_place,purchase_price,purchase_date,' +
            'stock_quantity,storage_location,note,scope,source,is_active,stock_confirmed_at,updated_at) ' +
            "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'manual',TRUE," +
            'CASE WHEN $9::numeric IS NULL THEN NULL ELSE now() END,now()) RETURNING *',
        [
            item.code,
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

export async function updatePartItem(code, item) {
    const { rows } = await query(
        'UPDATE erpmro.parts_items SET name=$2,scope=$3,model=$4,supplier=$5,' +
            'purchase_place=$6,purchase_price=$7,purchase_date=$8,unit=$9,' +
            'stock_quantity=$10,storage_location=$11,note=$12,source=$13,' +
            'stock_confirmed_at=$14,updated_at=$15,is_active=TRUE ' +
            'WHERE upper(code)=upper($1) RETURNING *',
        [
            code,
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

export async function syncGooglePartItems(rowsToSync, existingItems) {
    const existingByCode = new Map(
        existingItems.map((item) => [String(item.code).toUpperCase(), item])
    );
    return withTransaction(async (client) => {
        for (const row of rowsToSync) {
            if (row.issue || !['create', 'update'].includes(row.action)) continue;
            const code = String(row.code).toUpperCase();
            const existing = existingByCode.get(code);
            const now = new Date().toISOString();
            const item = {
                ...row,
                purchase_place: row.purchase_place || existing?.purchase_place || null,
                purchase_price: row.purchase_price ?? existing?.purchase_price ?? null,
                purchase_date: row.purchase_date || existing?.purchase_date || null,
                source: 'google_sheet',
                is_active: true,
                updated_at: row.dataChanged === false ? existing?.updated_at || now : now,
                stock_confirmed_at:
                    row.stock_quantity != null &&
                    (existing?.stock_quantity == null ||
                        Number(existing.stock_quantity) !== Number(row.stock_quantity))
                        ? now
                        : existing?.stock_confirmed_at || null
            };
            await client.query(
                'INSERT INTO erpmro.parts_items ' +
                    '(code,name,unit,model,supplier,purchase_place,purchase_price,purchase_date,' +
                    'stock_quantity,stock_source,storage_location,note,machine_hint,' +
                    'scope,source_scope,usage_source,source,source_sheet,source_gid,source_row,source_url,' +
                    'image_filename,image_count,is_active,stock_confirmed_at,updated_at) ' +
                    "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'google_sheet'," +
                    '$17,$18,$19,$20,$21,$22,TRUE,$23,$24) ' +
                    'ON CONFLICT (code) DO UPDATE SET name=EXCLUDED.name,unit=EXCLUDED.unit,' +
                    'model=EXCLUDED.model,supplier=EXCLUDED.supplier,scope=EXCLUDED.scope,' +
                    'source_scope=EXCLUDED.source_scope,usage_source=EXCLUDED.usage_source,' +
                    'stock_quantity=EXCLUDED.stock_quantity,stock_source=EXCLUDED.stock_source,' +
                    'storage_location=EXCLUDED.storage_location,note=EXCLUDED.note,machine_hint=EXCLUDED.machine_hint,' +
                    "source='google_sheet',source_sheet=EXCLUDED.source_sheet,source_gid=EXCLUDED.source_gid," +
                    'source_row=EXCLUDED.source_row,source_url=EXCLUDED.source_url,' +
                    "purchase_place=COALESCE(NULLIF(EXCLUDED.purchase_place,''),erpmro.parts_items.purchase_place)," +
                    'purchase_price=COALESCE(EXCLUDED.purchase_price,erpmro.parts_items.purchase_price),' +
                    'purchase_date=COALESCE(EXCLUDED.purchase_date,erpmro.parts_items.purchase_date),' +
                    'image_filename=COALESCE(erpmro.parts_items.image_filename,EXCLUDED.image_filename),' +
                    'image_count=GREATEST(erpmro.parts_items.image_count,EXCLUDED.image_count),' +
                    'stock_confirmed_at=COALESCE(EXCLUDED.stock_confirmed_at,erpmro.parts_items.stock_confirmed_at),' +
                    'updated_at=EXCLUDED.updated_at,is_active=TRUE',
                [
                    item.code,
                    item.name,
                    item.unit || 'cái',
                    item.model || null,
                    item.supplier || null,
                    item.purchase_place || null,
                    item.purchase_price,
                    item.purchase_date || null,
                    item.stock_quantity,
                    item.stock_source || null,
                    item.storage_location || null,
                    item.note || null,
                    item.machine_hint || null,
                    item.scope,
                    item.source_scope || null,
                    item.usage_source || null,
                    item.source_sheet || null,
                    item.source_gid || null,
                    item.source_row || null,
                    item.source_url || null,
                    item.image_filename || null,
                    item.image_count || 0,
                    item.stock_confirmed_at,
                    item.updated_at
                ]
            );
        }
    });
}
